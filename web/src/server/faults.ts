import { createHash } from "node:crypto";
import { waitUntil } from "@vercel/functions";
import { sql } from "drizzle-orm";
import { db, t } from "./db";

/** Names of things stay, values of people go: addresses, ids, tokens and whatever a query was given. */
const clean = (text: string) => text.split(/\nparams:/)[0]!
  .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, "…@…")
  .replace(/[0-9a-f]{8}-[0-9a-f-]{27}/gi, ":id")
  .replace(/\b(?=[\w-]*\d)[\w-]{24,}/g, "…")
  .replace(/(invalid input[^:]*): ".*"/g, '$1: "…"');
const cleanPlace = (place: string) => clean(place.split("?")[0]!).replace(/(\/(?:invites|invite|reset)\/)[^/\s]+/g, "$1…").slice(0, 200);

function read(error: unknown) {
  // A failed query says what was asked; the reason stands underneath.
  const top = error instanceof Error ? error : new Error(String(error));
  const root = top.cause instanceof Error ? top.cause : top;
  const stack = `${top.stack ?? ""}\n${root === top ? "" : root.stack ?? ""}`.split("\n").filter((line) => /^\s*at |^[\w$./<]*@/.test(line)).slice(0, 14).join("\n");
  return { message: clean(`${root.name === "Error" ? "" : `${root.name}: `}${root.message}`).slice(0, 500) || "?", stack: clean(stack).slice(0, 3000) || null };
}

export async function keepFault(source: string, place: string, message: string, stack: string | null) {
  const where = cleanPlace(place);
  const id = createHash("sha256").update([source, where, message.replace(/\d+/g, "#")].join("|")).digest("base64url").slice(0, 22);
  await db.insert(t.faults).values({ id, source, place: where, message, stack })
    .onConflictDoUpdate({ target: t.faults.id, set: { count: sql`${t.faults.count} + 1`, lastAt: new Date(), stack } });
}

/** Writes a fault of our own to the log and to the list administrators see. Never throws: it runs where something already went wrong. */
export function fault(source: string, error: unknown, place = "") {
  console.error(`[${source}]${place ? ` ${place}` : ""}`, error);
  const { message, stack } = read(error);
  const kept = keepFault(source, place, message, stack).catch(() => {/* Without a database the log is what there is. */});
  if (process.env.VERCEL) waitUntil(kept);
}

/** One that a browser reports about itself. */
export const browserFault = (input: { message: string; stack?: string; place: string }) =>
  keepFault("web", input.place, clean(input.message).slice(0, 500), input.stack ? clean(input.stack).slice(0, 3000) : null);
