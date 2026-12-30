import { cardUrl, summaryMail, summaryUrl } from "./summaries";
import { and, eq, gt, isNull, min, or, sql } from "drizzle-orm";
import { db, t } from "../db";
import type { Delivery } from "../db/schema";
import { sendMail } from "../mail";
import { pushToUser } from "../push";
import { describeNotification, localeFor, localeOf, type Locale } from "../../lib/describe";
import { env } from "../env";
import { fault } from "../faults";

const MAX_ATTEMPTS = 5;
const BATCH = 8;
/** Well inside a function's lifetime, so a slow provider never strands rows that were claimed but not tried. */
const BUDGET_MS = 45_000;

/** Delivers pending e-mails and pushes. Rows are leased a few at a time, so overlapping runs never send twice. */
export async function dispatchOutbox() {
  const start = Date.now();
  let delivered = 0;
  while (Date.now() - start < BUDGET_MS) {
    const count = await deliverBatch();
    delivered += count;
    if (count < BATCH) break;
  }
  return delivered;
}

let next: { at: number; timer: ReturnType<typeof setTimeout> } | undefined;
/** Delivers when a line of history closes. Where nothing keeps running, polling and the cron come across it. */
export function dispatchAt(at: number) {
  if (process.env.VERCEL || process.env.VITEST || (next && next.at <= at)) return;
  if (next) clearTimeout(next.timer);
  const timer = setTimeout(() => {
    next = undefined;
    dispatchOutbox().then(async () => {
      // The line may have been added to meanwhile, and others are waiting too.
      const [row] = await db.select({ at: min(t.notifications.createdAt) }).from(t.notifications).where(and(gt(t.notifications.createdAt, sql`now()`), or(eq(t.notifications.email, "pending"), eq(t.notifications.push, "pending"))));
      if (row?.at) dispatchAt(row.at.getTime());
    }).catch((error) => fault("outbox", error));
  }, Math.max(0, at - Date.now()) + 200);
  timer.unref();
  next = { at, timer };
}

async function deliverBatch() {
  const claimed = await db.execute<{ id: string }>(sql`
    update notifications set leased_until = now() + interval '2 minutes', attempts = attempts + 1
    where id in (
      select id from notifications
      where (email_state = 'pending' or push_state = 'pending')
        and (leased_until is null or leased_until < now()) and attempts < ${MAX_ATTEMPTS}
        and created_at > now() - interval '1 day' and created_at <= now()
      order by created_at limit ${BATCH} for update skip locked
    ) returning id`);
  await Promise.all(claimed.rows.map(({ id }) => deliver(id).catch((error) => fault("outbox", error))));
  return claimed.rows.length;
}

async function deliver(id: string) {
  const [row] = await db.select({
    note: t.notifications, user: t.users, actor: sql<string | null>`(select name from users a where a.id = ${t.notifications.actorId})`,
    cardTitle: t.cards.title, boardName: t.boards.name, workspaceName: t.workspaces.name,
  }).from(t.notifications)
    .innerJoin(t.users, and(eq(t.users.id, t.notifications.userId), isNull(t.users.disabledAt)))
    .leftJoin(t.cards, eq(t.cards.id, t.notifications.cardId))
    .leftJoin(t.boards, eq(t.boards.id, t.notifications.boardId))
    .innerJoin(t.workspaces, eq(t.workspaces.id, t.notifications.workspaceId))
    // Asked again at the last moment: whoever has left the workspace must not be told what is said in it.
    .innerJoin(t.members, and(eq(t.members.workspaceId, t.notifications.workspaceId), eq(t.members.userId, t.notifications.userId)))
    .where(eq(t.notifications.id, id));
  if (!row) return void (await db.update(t.notifications).set({ email: "none", push: "none", leasedUntil: null }).where(eq(t.notifications.id, id)));
  const { note, user } = row;
  const locale = localeFor(user.prefs);
  const timeZone = typeof user.prefs.timeZone === "string" ? user.prefs.timeZone : "Europe/Istanbul";
  const describe = (language: Locale) => describeNotification(language, note.type, { ...note.data, actor: row.actor }, timeZone);
  const text = describe(locale);
  const title = row.cardTitle ?? row.workspaceName;

  const attempt = async (state: Delivery, send: () => Promise<unknown>): Promise<Delivery> => {
    if (state !== "pending") return state;
    try { await send(); return "sent"; } catch (error) {
      fault("outbox", error);
      return note.attempts >= MAX_ATTEMPTS ? "failed" : "pending";
    }
  };
  // Someone who already saw it in the app does not need to be told again.
  const email = await attempt(note.readAt && note.email === "pending" ? "none" : note.email, async () => sendMail({
    to: user.email, locale, ...(note.cardId ? {
      subject: `${text}: ${title}`, heading: title,
      lines: [text, ...(typeof note.data.excerpt === "string" ? [`“${note.data.excerpt}”`] : []), row.boardName ?? ""],
      action: { label: locale === "tr" ? "Kartı aç" : "Open the card", url: cardUrl(note.workspaceId, note.cardId) },
    } : await summaryMail(note, note.data as Parameters<typeof summaryMail>[1], { locale, timeZone })),
  }, note.id));
  const push = await attempt(note.readAt && note.push === "pending" ? "none" : note.push, () => pushToUser(user.id, (deviceLocale) => {
    const text = describe(localeOf(user.prefs.locale, localeOf(deviceLocale)));
    return {
      title, body: typeof note.data.excerpt === "string" ? `${text}: ${note.data.excerpt}` : text,
      data: { notificationId: note.id, workspaceId: note.workspaceId, userId: user.id, server: env.appUrl,
        ...(note.cardId ? { boardId: note.boardId!, cardId: note.cardId } : { summary: new URL(summaryUrl(note.workspaceId, note.data as Parameters<typeof summaryUrl>[1])).search.slice(1) }) },
    };
  }));
  await db.update(t.notifications).set({ email, push, leasedUntil: null }).where(eq(t.notifications.id, id));
}
