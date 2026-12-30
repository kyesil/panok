import { and, asc, eq, isNull, sql } from "drizzle-orm";
import type { Locale } from "../../lib/describe";
import { t, type Tx } from "../db";
import type { ColumnKind } from "../db/schema";
import { AppError, found } from "../errors";
import { requireRole, type Ctx } from "./access";
import { discard, keysUnder } from "./files";
import { already, mutate } from "./mutation";
import { positionBefore } from "./position";
import { insertBoard } from "./workspaces";

const own = (ctx: Ctx, id: string) => and(eq(t.boards.workspaceId, ctx.workspaceId), eq(t.boards.id, id));

export const createBoard = (ctx: Ctx, input: { id?: string; /** For the five first columns, in order. */ columnIds?: string[]; name: string; color: string; locale: Locale }) => mutate(ctx, async (m) => {
  if (await already(m.tx, t.boards, ctx.workspaceId, input.id)) return { id: input.id! };
  const rows = await m.tx.select({ id: t.boards.id, position: t.boards.position }).from(t.boards)
    .where(eq(t.boards.workspaceId, ctx.workspaceId)).orderBy(asc(t.boards.position));
  const board = await insertBoard(m.tx, { workspaceId: ctx.workspaceId, createdBy: ctx.userId, position: positionBefore(rows, null), ...input });
  m.touch("workspace");
  return { id: board.id };
});

export const updateBoard = (ctx: Ctx, id: string, input: { name?: string; color?: string; archived?: boolean; beforeId?: string | null }) =>
  mutate(ctx, async (m) => {
    if (input.archived !== undefined) requireRole(ctx, "admin");
    const set: Partial<typeof t.boards.$inferInsert> = {};
    if (input.name !== undefined) set.name = input.name;
    if (input.color !== undefined) set.color = input.color;
    if (input.archived !== undefined) set.archivedAt = input.archived ? new Date() : null;
    if (input.beforeId !== undefined) {
      const rows = await m.tx.select({ id: t.boards.id, position: t.boards.position }).from(t.boards)
        .where(eq(t.boards.workspaceId, ctx.workspaceId)).orderBy(asc(t.boards.position));
      set.position = positionBefore(rows.filter((row) => row.id !== id), input.beforeId);
    }
    if (!Object.keys(set).length) return;
    found((await m.tx.update(t.boards).set(set).where(own(ctx, id)).returning({ id: t.boards.id }))[0]);
    m.touch("workspace");
    m.touch("board", id);
  });

export const deleteBoard = (ctx: Ctx, id: string) => mutate(ctx, async (m) => {
  requireRole(ctx, "admin");
  await discard(m.tx, await keysUnder(m.tx, sql`${t.attachments.cardId} in (select id from cards where board_id = ${id} and workspace_id = ${ctx.workspaceId})`));
  found((await m.tx.delete(t.boards).where(own(ctx, id)).returning({ id: t.boards.id }))[0]);
  m.touch("workspace");
  m.touch("board", id);
});

const columnRows = (tx: Tx, ctx: Ctx, boardId: string) => tx.select().from(t.columns)
  .where(and(eq(t.columns.workspaceId, ctx.workspaceId), eq(t.columns.boardId, boardId))).orderBy(asc(t.columns.position));

/** Keeps "is this job finished" true to the kind of the column it sits in. */
async function syncCompletion(tx: Tx, columnId: string, kind: ColumnKind) {
  if (kind === "done") await tx.update(t.cards).set({ completedAt: sql`now()` }).where(and(eq(t.cards.columnId, columnId), isNull(t.cards.completedAt)));
  else await tx.update(t.cards).set({ completedAt: null }).where(eq(t.cards.columnId, columnId));
}

export const createColumn = (ctx: Ctx, boardId: string, input: { id?: string; name: string; kind: ColumnKind }) => mutate(ctx, async (m) => {
  if (await already(m.tx, t.columns, ctx.workspaceId, input.id)) return { id: input.id! };
  found((await m.tx.select({ id: t.boards.id }).from(t.boards).where(own(ctx, boardId)))[0]);
  const rows = await columnRows(m.tx, ctx, boardId);
  const [column] = await m.tx.insert(t.columns)
    .values({ workspaceId: ctx.workspaceId, boardId, ...input, position: positionBefore(rows, null) }).returning({ id: t.columns.id });
  m.touch("board", boardId);
  return column;
});

export const updateColumn = (ctx: Ctx, boardId: string, id: string, input: { name?: string; kind?: ColumnKind; beforeId?: string | null }) =>
  mutate(ctx, async (m) => {
    const rows = await columnRows(m.tx, ctx, boardId);
    const column = found(rows.find((row) => row.id === id));
    const set: Partial<typeof t.columns.$inferInsert> = {};
    if (input.name !== undefined) set.name = input.name;
    if (input.kind !== undefined) set.kind = input.kind;
    if (input.beforeId !== undefined) set.position = positionBefore(rows.filter((row) => row.id !== id), input.beforeId);
    if (!Object.keys(set).length) return;
    await m.tx.update(t.columns).set(set).where(eq(t.columns.id, id));
    if (input.kind && input.kind !== column.kind) {
      await syncCompletion(m.tx, id, input.kind);
      // Open cards show whether the job is finished, so each of them has changed too.
      for (const card of await m.tx.select({ id: t.cards.id }).from(t.cards).where(eq(t.cards.columnId, id))) m.touch("card", boardId, card.id);
    }
    m.touch("board", boardId);
  });

/** Cards are never deleted along with a column: they move to the one named by the caller. */
export const deleteColumn = (ctx: Ctx, boardId: string, id: string, moveTo?: string) => mutate(ctx, async (m) => {
  const rows = await columnRows(m.tx, ctx, boardId);
  const from = found(rows.find((row) => row.id === id));
  if (rows.length === 1) throw new AppError("last_column");
  const cards = await m.tx.select({ id: t.cards.id }).from(t.cards).where(eq(t.cards.columnId, id)).orderBy(asc(t.cards.position));
  if (cards.length) {
    const target = rows.find((row) => row.id === moveTo && row.id !== id);
    if (!target) throw new AppError("column_not_empty", undefined, { count: cards.length });
    let existing = await m.tx.select({ id: t.cards.id, position: t.cards.position }).from(t.cards)
      .where(eq(t.cards.columnId, target.id)).orderBy(asc(t.cards.position));
    // Written into each card's history. Nobody is notified: forty messages about one tidy-up would be noise.
    const data = { from: from.id, to: target.id, fromName: from.name, toName: target.name, toKind: target.kind };
    for (const card of cards) {
      const position = positionBefore(existing, null);
      await m.activity({ id: card.id, boardId }, "card.moved", data, { columnId: target.id, position, lastMovedAt: new Date() }, { silent: true });
      existing = [...existing, { id: card.id, position }];
    }
    await syncCompletion(m.tx, target.id, target.kind);
  }
  await m.tx.delete(t.columns).where(eq(t.columns.id, id));
  m.touch("board", boardId);
});
