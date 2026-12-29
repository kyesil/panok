import { eq } from "drizzle-orm";
import { db, t } from "../db";
import type { ColumnKind } from "../db/schema";
import { AppError } from "../errors";
import type { Actor } from "./access";
import { initialPositions } from "./position";

/** What someone wrote on a phone before signing in. One person's work, so "mine" stands wherever a member would be named. */
export type PhoneBook = {
  id: string; name: string;
  boards: { id: string; name: string; color: string; archived: boolean; columns: { id: string; name: string; kind: ColumnKind }[] }[];
  labels: { id: string; name: string; color: string }[];
  organizations: { id: string; name: string; kind: "municipality" | "company" | "other"; phone?: string | null; email?: string | null; address?: string | null; notes?: string | null; lat?: number | null; lng?: number | null }[];
  contacts: { id: string; organizationId: string | null; name: string; title?: string | null; phone?: string | null; email?: string | null }[];
  /** In board order. */
  cards: {
    id: string; number: number; columnId: string; title: string; description: string; startAt: Date | null; dueAt: Date | null; dueHasTime: boolean; remindMinutes: number | null;
    completedAt: Date | null; archivedAt: Date | null; createdAt: Date; lastMovedAt: Date; organizationId: string | null; contactId: string | null;
    labelIds: string[]; mine: boolean; watching: boolean;
    subtasks: { id: string; title: string; doneAt: Date | null; mine: boolean }[];
    comments: { id: string; body: string; createdAt: Date; editedAt: Date | null }[];
    /** Oldest first. */
    activity: { type: string; data: Record<string, unknown>; createdAt: Date }[];
  }[];
};

const CHUNK = 500;

/**
 * Turns it into a workspace of the person's own, under the ids the phone gave. All or nothing, and safe to send again:
 * a phone that lost the answer gets the same one. References that lead nowhere are refused by the database.
 */
export async function importPhoneBook(actor: Actor, book: PhoneBook) {
  return db.transaction(async (tx) => {
    const [made] = await tx.insert(t.workspaces).values({ id: book.id, name: book.name, createdBy: actor.userId, cardCounter: Math.max(0, ...book.cards.map((card) => card.number)) }).onConflictDoNothing().returning();
    if (!made) {
      const [workspace] = await tx.select({ createdBy: t.workspaces.createdBy }).from(t.workspaces).where(eq(t.workspaces.id, book.id));
      if (workspace?.createdBy !== actor.userId) throw new AppError("not_found");
      return { id: book.id, again: true };
    }
    const ws = { workspaceId: book.id };
    const insert = async <R>(rows: R[], put: (part: R[]) => PromiseLike<unknown>) => { for (let i = 0; i < rows.length; i += CHUNK) await put(rows.slice(i, i + CHUNK)); };

    await tx.insert(t.members).values({ ...ws, userId: actor.userId, role: "owner" });
    const boardAt = initialPositions(book.boards.length);
    await tx.insert(t.boards).values(book.boards.map(({ id, name, color, archived }, i) => ({ ...ws, id, name, color, position: boardAt[i], archivedAt: archived ? new Date() : null, createdBy: actor.userId })));
    const boardOf = new Map<string, string>();
    for (const board of book.boards) {
      const at = initialPositions(board.columns.length);
      for (const column of board.columns) boardOf.set(column.id, board.id);
      await tx.insert(t.columns).values(board.columns.map((column, i) => ({ ...ws, ...column, boardId: board.id, position: at[i] })));
    }
    await insert(book.labels, (rows) => tx.insert(t.labels).values(rows.map((row) => ({ ...ws, ...row }))));
    await insert(book.organizations, (rows) => tx.insert(t.organizations).values(rows.map((row) => ({ ...ws, ...row }))));
    await insert(book.contacts, (rows) => tx.insert(t.contacts).values(rows.map((row) => ({ ...ws, ...row }))));

    const inColumn = new Map<string, number>();
    for (const card of book.cards) inColumn.set(card.columnId, (inColumn.get(card.columnId) ?? 0) + 1);
    const places = new Map([...inColumn].map(([column, count]) => [column, initialPositions(count)]));
    const rows = book.cards.map((card) => {
      const boardId = boardOf.get(card.columnId);
      if (!boardId) throw new AppError("invalid", "A card stands in no column");
      const { number, title, description, startAt, dueAt, dueHasTime, completedAt, archivedAt, createdAt, lastMovedAt, organizationId, contactId } = card;
      return {
        ...ws, id: card.id, boardId, columnId: card.columnId, number, title, description, position: places.get(card.columnId)!.shift()!, startAt, dueAt, dueHasTime,
        remindMinutes: card.remindMinutes, remindAt: dueAt && card.remindMinutes != null ? new Date(dueAt.getTime() - card.remindMinutes * 60_000) : null,
        completedAt, archivedAt, createdAt, lastMovedAt, organizationId, contactId, createdBy: actor.userId, lastActivityAt: card.activity.at(-1)?.createdAt ?? createdAt,
      };
    });
    await insert(rows, (part) => tx.insert(t.cards).values(part));
    const each = <R>(make: (card: PhoneBook["cards"][number]) => R[]) => book.cards.flatMap(make);
    const me = { ...ws, userId: actor.userId };
    await insert(each((card) => [...new Set(card.labelIds)].map((labelId) => ({ ...ws, cardId: card.id, labelId }))), (part) => tx.insert(t.cardLabels).values(part));
    await insert(each((card) => (card.mine ? [{ ...me, cardId: card.id }] : [])), (part) => tx.insert(t.assignees).values(part));
    await insert(each((card) => (card.watching ? [{ ...me, cardId: card.id }] : [])), (part) => tx.insert(t.watchers).values(part));
    await insert(each((card) => { const at = initialPositions(card.subtasks.length); return card.subtasks.map(({ mine, ...subtask }, i) => ({ ...ws, ...subtask, cardId: card.id, assigneeId: mine ? actor.userId : null, position: at[i] })); }), (part) => tx.insert(t.subtasks).values(part));
    await insert(each((card) => card.comments.map((comment) => ({ ...ws, ...comment, cardId: card.id, authorId: actor.userId }))), (part) => tx.insert(t.comments).values(part));
    // On the phone the person had no name yet.
    const [{ name }] = await tx.select({ name: t.users.name }).from(t.users).where(eq(t.users.id, actor.userId));
    // In the order things happened across all cards, because the history is read by id.
    const history = each((card) => card.activity.map((entry) => ({ ...ws, ...entry, ...(Array.isArray(entry.data.names) ? { data: { names: [name] } } : {}), boardId: boardOf.get(card.columnId)!, cardId: card.id, actorId: actor.userId, via: "mobile" }))).sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
    const last = new Map<string, number>();
    await insert(history, async (part) => { for (const row of await tx.insert(t.activities).values(part).returning({ id: t.activities.id, cardId: t.activities.cardId })) last.set(row.cardId, Math.max(row.id, last.get(row.cardId) ?? 0)); });
    for (const [cardId, lastActivityId] of last) await tx.update(t.cards).set({ lastActivityId }).where(eq(t.cards.id, cardId));
    await tx.update(t.users).set({ lastWorkspaceId: book.id }).where(eq(t.users.id, actor.userId));
    return { id: book.id, again: false };
  }).catch((error) => {
    // 23xxx: something points at nothing, or an id is taken.
    const code = error?.cause?.code ?? error?.code;
    throw typeof code === "string" && code.startsWith("23") ? new AppError("invalid", "The phone's data does not fit together") : error;
  });
}
