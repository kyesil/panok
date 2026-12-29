import { and, desc, eq, sql } from "drizzle-orm";
import { ask, type Turn } from "../ai/assistant";
import type { ToolScope } from "../ai/tools";
import { brief } from "../../lib/brief";
import { db, t } from "../db";
import { AppError, found } from "../errors";
import type { Ctx } from "./access";

/** After this long without an answer the server that was working on it is gone. */
const GIVEN_UP = 10 * 60_000;
const own = (ctx: Ctx, id: string) => and(eq(t.talks.id, id), eq(t.talks.workspaceId, ctx.workspaceId), eq(t.talks.userId, ctx.userId));
type Row = typeof t.talks.$inferSelect;
const waiting = (row: Row) => !!row.askedAt && Date.now() - row.askedAt.getTime() < GIVEN_UP;
const shape = (row: Row) => ({
  id: row.id, title: row.title, boardId: row.boardId, updatedAt: row.updatedAt, waiting: waiting(row),
  /** Why the last question has no answer. */
  failed: waiting(row) || row.turns.at(-1)?.role !== "user" ? null : row.failed ?? { code: "ai_failed", message: null },
});

/** What someone asked Panok, the latest first. Nobody else sees them. */
export async function listTalks(ctx: Ctx) {
  const rows = await db.select().from(t.talks).where(and(eq(t.talks.userId, ctx.userId), eq(t.talks.workspaceId, ctx.workspaceId))).orderBy(desc(t.talks.updatedAt)).limit(100);
  return rows.map((row) => ({ ...shape(row), glimpse: row.turns.at(-1)?.role === "assistant" ? brief(row.turns.at(-1)!.content, 160) : null }));
}
export async function getTalk(ctx: Ctx, id: string) {
  const row = found((await db.select().from(t.talks).where(own(ctx, id)))[0]);
  return { ...shape(row), turns: row.turns };
}
export async function deleteTalk(ctx: Ctx, id: string) {
  found((await db.delete(t.talks).where(own(ctx, id)).returning({ id: t.talks.id }))[0]);
}

/** Asks within a conversation, which starts with its first question. The question is written down before the answer is looked for, so leaving the screen loses neither. */
export async function askInTalk(ctx: Ctx, id: string, question: string, scope: ToolScope, provider?: string) {
  const row = await db.transaction(async (tx) => {
    const [known] = await tx.select().from(t.talks).where(eq(t.talks.id, id)).for("update");
    const now = new Date();
    if (!known) return (await tx.insert(t.talks).values({ id, workspaceId: ctx.workspaceId, userId: ctx.userId, boardId: scope.boardId ?? null, title: question.replace(/\s+/g, " ").slice(0, 200), turns: [{ role: "user", content: question }], askedAt: now, updatedAt: now }).returning())[0]!;
    if (known.userId !== ctx.userId || known.workspaceId !== ctx.workspaceId) throw new AppError("not_found");
    if (waiting(known)) throw new AppError("conflict");
    // A question that got no answer makes room: asked again, or replaced by another.
    const before = known.turns.at(-1)?.role === "user" ? known.turns.slice(0, -1) : known.turns;
    return (await tx.update(t.talks).set({ turns: [...before, { role: "user", content: question }], askedAt: now, updatedAt: now, failed: null, ...(before.length ? {} : { title: question.replace(/\s+/g, " ").slice(0, 200) }) }).where(eq(t.talks.id, id)).returning())[0]!;
  });
  const mine = and(own(ctx, id), eq(t.talks.askedAt, row.askedAt!));
  try {
    const answer = await ask(ctx, row.turns.slice(-19), { ...scope, boardId: row.boardId ?? undefined }, undefined, provider);
    const turn: Turn = { role: "assistant", content: answer };
    await db.update(t.talks).set({ turns: sql`${t.talks.turns} || ${JSON.stringify([turn])}::jsonb`, askedAt: null, failed: null, updatedAt: new Date() }).where(mine);
    return answer;
  } catch (error) {
    await db.update(t.talks).set({ askedAt: null, failed: { code: error instanceof AppError ? error.code : "ai_failed", message: error instanceof AppError && error.message !== error.code ? error.message.slice(0, 300) : null } }).where(mine);
    throw error;
  }
}
