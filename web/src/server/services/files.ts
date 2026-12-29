import { randomUUID } from "node:crypto";
import { and, eq, lt, type SQL } from "drizzle-orm";
import { background } from "../background";
import { db, t, type Tx } from "../db";
import { env } from "../env";
import { AppError, found } from "../errors";
import { fault } from "../faults";
import { storage, writeLocal } from "../storage";
import { enter, type Actor, type Ctx } from "./access";
import { mutate, type Mutation } from "./mutation";

export async function startUpload(ctx: Ctx, cardId: string, input: { id?: string; name: string; mime: string; size: number }) {
  if (ctx.key?.scope === "read") throw new AppError("read_only_key");
  if (input.size > env.maxUploadBytes) throw new AppError("file_too_large", undefined, { max: env.maxUploadBytes });
  found((await db.select({ id: t.cards.id }).from(t.cards).where(and(eq(t.cards.workspaceId, ctx.workspaceId), eq(t.cards.id, cardId))))[0]);
  const id = input.id ?? randomUUID();
  const storageKey = `${ctx.workspaceId}/${id}`;
  const made = await db.insert(t.attachments).values({ workspaceId: ctx.workspaceId, cardId, uploaderId: ctx.userId, storageKey, ...input, id }).onConflictDoNothing().returning({ id: t.attachments.id });
  if (!made.length) {
    // A phone that lost the answer asks again: go on where it stopped, or say that the file is already here.
    const [known] = await db.select().from(t.attachments).where(and(eq(t.attachments.id, id), eq(t.attachments.workspaceId, ctx.workspaceId), eq(t.attachments.cardId, cardId), eq(t.attachments.uploaderId, ctx.userId), eq(t.attachments.size, input.size)));
    if (found(known).status === "ready") return { id, ready: true };
  }
  return { id, ...(await storage().upload({ id, key: storageKey, mime: input.mime, size: input.size })) };
}

/** Receives the bytes when files are kept on this server. Only the person who started the upload may send them. */
export async function receiveUpload(actor: Actor, id: string, request: Request) {
  if (env.storageDriver !== "local") throw new AppError("not_found");
  if (actor.key?.scope === "read") throw new AppError("read_only_key");
  const [row] = await db.select().from(t.attachments).where(and(eq(t.attachments.id, id), eq(t.attachments.uploaderId, actor.userId), eq(t.attachments.status, "pending")));
  const file = found(row);
  // The person may have left, or the key may belong to another workspace, since the upload was announced.
  await enter(actor, file.workspaceId);
  const parts: Uint8Array[] = [];
  let received = 0;
  for await (const part of (request.body ?? []) as AsyncIterable<Uint8Array>) {
    received += part.byteLength;
    if (received > file.size) throw new AppError("upload_incomplete");
    parts.push(part);
  }
  if (received !== file.size) throw new AppError("upload_incomplete");
  await writeLocal(file.storageKey, Buffer.concat(parts));
}

export async function finishUpload(ctx: Ctx, cardId: string, id: string) {
  const mine = and(eq(t.attachments.workspaceId, ctx.workspaceId), eq(t.attachments.cardId, cardId), eq(t.attachments.id, id), eq(t.attachments.uploaderId, ctx.userId));
  const file = found((await db.select().from(t.attachments).where(mine))[0]);
  if (file.status === "ready") return;
  // The stored object decides, not the client's word.
  if ((await storage().size(file.storageKey)) !== file.size) throw new AppError("upload_incomplete");
  await mutate(ctx, async (m) => {
    const [ready] = await m.tx.update(t.attachments).set({ status: "ready" }).where(and(mine, eq(t.attachments.status, "pending"))).returning();
    if (!ready) return;
    const card = found((await m.tx.select().from(t.cards).where(eq(t.cards.id, cardId)))[0]);
    await m.activity(card, "file.added", { name: file.name });
    await m.notify(await m.audience(cardId), card, "updated", { activity: "file.added", name: file.name });
  });
}

// Shown in the browser. Everything else, HTML and SVG included, is only ever offered as a download.
const INLINE = /^(image\/(png|jpe?g|gif|webp|avif)|application\/pdf|video\/(mp4|webm)|audio\/(mpeg|mp4|ogg|wav))$/;

export async function openFile(ctx: Ctx, cardId: string, id: string, download: boolean) {
  const file = found((await db.select().from(t.attachments).where(and(
    eq(t.attachments.workspaceId, ctx.workspaceId), eq(t.attachments.cardId, cardId), eq(t.attachments.id, id), eq(t.attachments.status, "ready"))))[0]);
  const inline = !download && INLINE.test(file.mime);
  const mime = inline ? file.mime : "application/octet-stream";
  const ascii = file.name.replace(/[^\x20-\x7e]|["\\]/g, "_");
  const disposition = `${inline ? "inline" : "attachment"}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(file.name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16)}`)}`;
  return { ...(await storage().download(file.storageKey, disposition, mime)), mime, disposition };
}

export async function eraseFile(m: Mutation, cardId: string, id: string) {
  const [file] = await m.tx.delete(t.attachments).where(and(
    eq(t.attachments.workspaceId, m.ctx.workspaceId), eq(t.attachments.cardId, cardId), eq(t.attachments.id, id))).returning();
  const card = found((await m.tx.select().from(t.cards).where(eq(t.cards.id, found(file).cardId)))[0]);
  await m.activity(card, "file.removed", { name: file.name });
  await discard(m.tx, [file.storageKey]);
}
export const removeFile = (ctx: Ctx, cardId: string, id: string) => mutate(ctx, (m) => eraseFile(m, cardId, id));

/** Notes stored objects for removal in the same transaction that forgets them, so a failure in between leaves nothing behind for good. */
export async function discard(tx: Tx | typeof db, keys: string[]) {
  for (let i = 0; i < keys.length; i += 500) await tx.insert(t.trash).values(keys.slice(i, i + 500).map((key) => ({ key }))).onConflictDoNothing();
  // After the transaction has had time to end; what this run misses, the next one or the hourly cleaning takes.
  if (keys.length) background("files", async () => { await new Promise((done) => setTimeout(done, 1500)); await emptyTrash(); });
}
export const keysUnder = async (tx: Tx, where: SQL) => (await tx.select({ key: t.attachments.storageKey }).from(t.attachments).where(where)).map((row) => row.key);

export async function emptyTrash() {
  const rows = await db.select().from(t.trash).orderBy(t.trash.createdAt).limit(500);
  for (let i = 0; i < rows.length; i += 20) await Promise.all(rows.slice(i, i + 20).map(async ({ key }) => {
    try { await storage().remove(key); await db.delete(t.trash).where(eq(t.trash.key, key)); } catch (error) { fault("files", error); }
  }));
}

/** Uploads that never finished. */
export async function sweepUploads() {
  const rows = await db.delete(t.attachments).where(and(eq(t.attachments.status, "pending"), lt(t.attachments.createdAt, new Date(Date.now() - 86_400_000)))).returning({ key: t.attachments.storageKey });
  await discard(db, rows.map((row) => row.key));
}
