import { randomUUID } from "node:crypto";
import { and, desc, eq, isNull, lt, sql, type SQL } from "drizzle-orm";
import { background } from "../background";
import { db, t, type Tx } from "../db";
import { env } from "../env";
import { AppError, found } from "../errors";
import { fault } from "../faults";
import { storage, writeLocal } from "../storage";
import { textOf } from "../text";
import { enter, type Actor, type Ctx } from "./access";
import { escapeLike, fold } from "./cards";
import { mutate, type Mutation } from "./mutation";

/** Null: a file of the workspace itself. Undefined: wherever it is. */
type Place = string | null | undefined;
const at = (cardId: Place) => (cardId === undefined ? undefined : cardId === null ? isNull(t.attachments.cardId) : eq(t.attachments.cardId, cardId));

export async function startUpload(ctx: Ctx, cardId: string | null, input: { id?: string; name: string; mime: string; size: number }) {
  if (ctx.key?.scope === "read") throw new AppError("read_only_key");
  if (input.size > env.maxUploadBytes) throw new AppError("file_too_large", undefined, { max: env.maxUploadBytes });
  if (cardId) found((await db.select({ id: t.cards.id }).from(t.cards).where(and(eq(t.cards.workspaceId, ctx.workspaceId), eq(t.cards.id, cardId))))[0]);
  const id = input.id ?? randomUUID();
  const storageKey = `${ctx.workspaceId}/${id}`;
  const made = await db.insert(t.attachments).values({ workspaceId: ctx.workspaceId, cardId, uploaderId: ctx.userId, storageKey, ...input, id }).onConflictDoNothing().returning({ id: t.attachments.id });
  if (!made.length) {
    // A phone that lost the answer asks again: go on where it stopped, or say that the file is already here.
    const [known] = await db.select().from(t.attachments).where(and(eq(t.attachments.id, id), eq(t.attachments.workspaceId, ctx.workspaceId), at(cardId), eq(t.attachments.uploaderId, ctx.userId), eq(t.attachments.size, input.size)));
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

export async function finishUpload(ctx: Ctx, cardId: string | null, id: string) {
  const mine = and(eq(t.attachments.workspaceId, ctx.workspaceId), at(cardId), eq(t.attachments.id, id), eq(t.attachments.uploaderId, ctx.userId));
  const file = found((await db.select().from(t.attachments).where(mine))[0]);
  if (file.status === "ready") return;
  // The stored object decides, not the client's word.
  if ((await storage().size(file.storageKey)) !== file.size) throw new AppError("upload_incomplete");
  await mutate(ctx, async (m) => {
    const [ready] = await m.tx.update(t.attachments).set({ status: "ready" }).where(and(mine, eq(t.attachments.status, "pending"))).returning();
    if (!ready) return;
    if (!cardId) return m.touch("workspace");
    const card = found((await m.tx.select().from(t.cards).where(eq(t.cards.id, cardId)))[0]);
    await m.activity(card, "file.added", { name: file.name });
    await m.notify(await m.audience(cardId), card, "updated", { activity: "file.added", name: file.name });
  });
  background("files", () => readFiles(ctx.workspaceId));
}

// Shown in the browser. Everything else, HTML and SVG included, is only ever offered as a download.
const INLINE = /^(image\/(png|jpe?g|gif|webp|avif)|application\/pdf|video\/(mp4|webm)|audio\/(mpeg|mp4|ogg|wav))$/;

export async function openFile(ctx: Ctx, cardId: Place, id: string, download: boolean) {
  const file = found((await db.select().from(t.attachments).where(and(
    eq(t.attachments.workspaceId, ctx.workspaceId), at(cardId), eq(t.attachments.id, id), eq(t.attachments.status, "ready"))))[0]);
  const inline = !download && INLINE.test(file.mime);
  const mime = inline ? file.mime : "application/octet-stream";
  const ascii = file.name.replace(/[^\x20-\x7e]|["\\]/g, "_");
  const disposition = `${inline ? "inline" : "attachment"}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(file.name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16)}`)}`;
  return { ...(await storage().download(file.storageKey, disposition, mime)), mime, disposition };
}

export async function eraseFile(m: Mutation, cardId: Place, id: string) {
  const [file] = await m.tx.delete(t.attachments).where(and(
    eq(t.attachments.workspaceId, m.ctx.workspaceId), at(cardId), eq(t.attachments.id, id))).returning();
  if (found(file).cardId) await m.activity(found((await m.tx.select().from(t.cards).where(eq(t.cards.id, file.cardId!)))[0]), "file.removed", { name: file.name });
  else m.touch("workspace");
  await discard(m.tx, [file.storageKey]);
}
export const removeFile = (ctx: Ctx, cardId: Place, id: string) => mutate(ctx, (m) => eraseFile(m, cardId, id));

/* ---- every file of the workspace -------------------------------------------- */
export type FileKind = "image" | "document" | "other";
export type FileFilter = { q?: string; kind?: FileKind; /** Attached to a card, or only to the workspace. */ place?: "card" | "loose"; boardId?: string; cardId?: string; ids?: string[]; limit?: number; offset?: number };
const DOCUMENT = "\\.(pdf|docx?|xls[xm]?|pptx?|od[tsp]|txt|md|csv|rtf)$";

/** Newest first. Words are looked for in the name, in the card's title and in what the file says. */
export async function listFiles(ctx: Ctx, filter: FileFilter) {
  const { limit = 50, offset = 0 } = filter;
  const where: SQL[] = [sql`a.workspace_id = ${ctx.workspaceId}`, sql`a.status = 'ready'`];
  if (filter.kind) where.push(filter.kind === "image" ? sql`a.mime like 'image/%'` : filter.kind === "document" ? sql`a.name ~* ${DOCUMENT}` : sql`a.mime not like 'image/%' and a.name !~* ${DOCUMENT}`);
  if (filter.place) where.push(filter.place === "card" ? sql`a.card_id is not null` : sql`a.card_id is null`);
  if (filter.boardId) where.push(sql`c.board_id = ${filter.boardId}`);
  if (filter.cardId) where.push(sql`a.card_id = ${filter.cardId}`);
  if (filter.ids) where.push(sql`a.id = any(${sql.param(filter.ids)}::uuid[])`);
  const words = filter.q?.trim().split(/\s+/).filter(Boolean).slice(0, 8) ?? [];
  const has = (column: SQL, word: string) => sql`${fold(column)} like '%' || ${fold(escapeLike(word))} || '%'`;
  for (const word of words) where.push(sql`(${has(sql`a.name`, word)} or ${has(sql`coalesce(c.title, '')`, word)} or ${has(sql`coalesce(x.text, '')`, word)})`);
  // Where the first word stands in the text, for a glimpse of it. Folding keeps every letter's place.
  const place = words.length ? sql`position(${fold(words[0]!)} in ${fold(sql`x.text`)})` : sql`0`;
  const { rows } = await db.execute<{ id: string; name: string; mime: string; size: number; createdAt: string; uploaderId: string | null; cardId: string | null; cardTitle: string | null; cardNumber: number | null; boardId: string | null; readable: boolean | null; glimpse: string | null; total: number }>(sql`
    select a.id, a.name, a.mime, a.size::float8 size, a.created_at "createdAt", a.uploader_id "uploaderId", a.card_id "cardId", c.title "cardTitle", c.number "cardNumber", c.board_id "boardId",
      case when x.file_id is null then null else x.text is not null end readable, case when ${place} > 0 then substr(x.text, greatest(1, ${place} - 80), 240) end glimpse, count(*) over ()::int total
    from attachments a left join cards c on c.id = a.card_id left join file_texts x on x.file_id = a.id
    where ${sql.join(where, sql` and `)} order by a.created_at desc, a.id limit ${limit} offset ${offset}`);
  return { total: rows[0]?.total ?? 0, files: rows.map(({ total: _, ...row }) => ({ ...row, createdAt: new Date(row.createdAt).toISOString(), glimpse: row.glimpse?.replace(/\s+/g, " ").trim() ?? null })) };
}

const LARGEST_READ = 30_000_000;
/** Reads what files say, the newest first, a few at a time: right after an upload, before a search, and hourly for what was missed. */
export async function readFiles(workspaceId?: string, most = 25) {
  const rows = await db.select({ file: t.attachments }).from(t.attachments).leftJoin(t.fileTexts, eq(t.fileTexts.fileId, t.attachments.id))
    .where(and(eq(t.attachments.status, "ready"), isNull(t.fileTexts.fileId), workspaceId ? eq(t.attachments.workspaceId, workspaceId) : undefined)).orderBy(desc(t.attachments.createdAt)).limit(most);
  for (const { file } of rows) {
    let text: string | null = null;
    // A broken or locked file is not a fault of the server: it just has nothing to read.
    if (file.size <= LARGEST_READ && !/^(image|video|audio)\//.test(file.mime)) {
      const bytes = await storage().read(file.storageKey);
      text = await textOf(file.name, file.mime, bytes).catch(() => null);
    }
    await db.insert(t.fileTexts).select(db.select({ fileId: t.attachments.id, text: sql<string | null>`${text}`.as("text"), createdAt: sql<Date>`now()`.as("created_at") }).from(t.attachments).where(eq(t.attachments.id, file.id))).onConflictDoNothing();
  }
}

/** One file as the assistant gets it: its text, or the bytes where only looking helps. */
export async function readFile(ctx: Ctx, id: string) {
  const file = found((await db.select().from(t.attachments).where(and(eq(t.attachments.workspaceId, ctx.workspaceId), eq(t.attachments.id, id), eq(t.attachments.status, "ready"))))[0]);
  const known = async () => (await db.select().from(t.fileTexts).where(eq(t.fileTexts.fileId, id)))[0];
  let row = await known();
  if (!row) { await readFiles(ctx.workspaceId); row = await known(); }
  return { ...file, text: row?.text ?? null, bytes: () => storage().read(file.storageKey) };
}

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
