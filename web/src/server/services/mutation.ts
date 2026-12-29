import { and, eq, inArray, isNull, sql, type SQL } from "drizzle-orm";
import { background } from "../background";
import { db, t, type Tx } from "../db";
import type { Delivery, Role } from "../db/schema";
import { AppError, found } from "../errors";
import type { Ctx } from "./access";
import { dispatchOutbox } from "./outbox";

export type NotificationType = "assigned" | "mentioned" | "commented" | "moved" | "completed" | "updated" | "reminder";
type Subject = { id: string; boardId: string };

/** Direct messages to a person also go out by e-mail; ambient movement does not. */
const EMAILED = new Set<NotificationType>(["assigned", "mentioned", "reminder"]);

export class Mutation {
  private touched = new Map<string, { scope: "card" | "board" | "workspace"; boardId?: string; cardId?: string }>();
  notified = 0;

  constructor(readonly tx: Tx, readonly ctx: Omit<Ctx, "role" | "userId"> & { userId: string | null }, readonly seq: number) {}

  touch(scope: "card" | "board" | "workspace", boardId?: string, cardId?: string) {
    this.touched.set(`${scope}:${boardId}:${cardId}`, { scope, boardId, cardId });
  }

  /** Records what happened, makes it the card's latest state and bumps the card's version. */
  async activity(card: Subject, type: string, data: Record<string, unknown> = {}, set: Partial<typeof t.cards.$inferInsert> = {}) {
    const [row] = await this.tx.insert(t.activities).values({
      workspaceId: this.ctx.workspaceId, boardId: card.boardId, cardId: card.id,
      actorId: this.ctx.userId, via: this.ctx.via, type, data,
    }).returning({ id: t.activities.id, createdAt: t.activities.createdAt });
    await this.tx.update(t.cards).set({
      ...set, lastActivityId: row.id, lastActivityAt: row.createdAt, version: sql`${t.cards.version} + 1`,
    }).where(eq(t.cards.id, card.id));
    this.touch("card", card.boardId, card.id);
    return row.id;
  }

  /** Everyone doing or following the card. */
  async audience(cardId: string) {
    const rows = await this.tx.execute<{ user_id: string }>(sql`
      select user_id from card_assignees where card_id = ${cardId}
      union select user_id from card_watchers where card_id = ${cardId}`);
    return rows.rows.map((row) => row.user_id);
  }

  async notify(userIds: Iterable<string>, card: Subject, type: NotificationType, data: Record<string, unknown>, dedupeKey?: string) {
    const targets = [...new Set(userIds)].filter((userId) => userId !== this.ctx.userId);
    if (!targets.length) return;
    const people = await this.tx.select({ id: t.users.id, prefs: t.users.prefs }).from(t.users).where(and(inArray(t.users.id, targets), isNull(t.users.disabledAt),
      // Nothing from someone they have blocked.
      this.ctx.userId ? sql`not exists (select 1 from user_blocks b where b.user_id = ${t.users.id} and b.blocked_id = ${this.ctx.userId})` : undefined));
    if (!people.length) return;
    await this.tx.insert(t.notifications).values(people.map((person) => ({
      userId: person.id, workspaceId: this.ctx.workspaceId, boardId: card.boardId, cardId: card.id,
      actorId: this.ctx.userId, type, data, dedupeKey,
      email: (EMAILED.has(type) && person.prefs.emailNotifications !== false ? "pending" : "none") as Delivery,
      push: (person.prefs.pushNotifications !== false ? "pending" : "none") as Delivery,
    }))).onConflictDoNothing();
    this.notified += people.length;
  }

  async flush() {
    if (!this.touched.size) return;
    await this.tx.insert(t.changes).values([...this.touched.values()].map((change) => ({
      workspaceId: this.ctx.workspaceId, seq: this.seq, ...change,
    })));
  }
}

/** Withdraws what has not gone out yet: the job is finished, moved to another day, or the person has left. */
export const cancelDeliveries = (tx: Tx, where: SQL | undefined) => tx.update(t.notifications).set({
  email: sql`case when ${t.notifications.email} = 'pending' then 'none' else ${t.notifications.email} end`,
  push: sql`case when ${t.notifications.push} = 'pending' then 'none' else ${t.notifications.push} end`,
}).where(and(where, sql`(${t.notifications.email} = 'pending' or ${t.notifications.push} = 'pending')`));
export const cancelReminders = (tx: Tx, cardId: string) => cancelDeliveries(tx, and(eq(t.notifications.cardId, cardId), eq(t.notifications.type, "reminder")));

/**
 * The only way tenant data is written. Takes the workspace row lock first, so mutations in a workspace are serial:
 * revisions commit in order (a reader never skips one) and neighbours read for a move cannot change underneath it.
 */
export async function mutate<T>(
  ctx: Omit<Ctx, "role" | "userId"> & { userId: string | null; role?: Role },
  work: (m: Mutation) => Promise<T>,
): Promise<T> {
  if (ctx.key?.scope === "read") throw new AppError("read_only_key");
  let notified = 0;
  const result = await db.transaction(async (tx) => {
    const [workspace] = await tx.update(t.workspaces)
      .set({ changeSeq: sql`${t.workspaces.changeSeq} + 1` })
      .where(eq(t.workspaces.id, ctx.workspaceId))
      .returning({ seq: t.workspaces.changeSeq });
    const m = new Mutation(tx, ctx, found(workspace).seq);
    if (ctx.userId) {
      // The request may have waited behind the one that removed or demoted this person.
      const [member] = await tx.select({ role: t.members.role }).from(t.members).where(and(eq(t.members.workspaceId, ctx.workspaceId), eq(t.members.userId, ctx.userId)));
      const { role } = found(member);
      if (ctx.role && !ctx.key && ctx.role !== role) throw new AppError("forbidden", "Your role has changed");
    }
    const value = await work(m);
    await m.flush();
    notified = m.notified;
    return value;
  });
  if (notified) background("outbox", dispatchOutbox);
  return result;
}

type Named = typeof t.boards | typeof t.columns | typeof t.labels | typeof t.organizations | typeof t.contacts | typeof t.subtasks | typeof t.comments;
/** Whether a request that carries its own id has been here before. An id used in another workspace is not found, as if it did not exist. */
export async function already(tx: Tx, table: Named, workspaceId: string, id: string | undefined) {
  if (!id) return false;
  const [row] = await tx.select({ workspaceId: table.workspaceId }).from(table as typeof t.labels).where(eq(table.id, id));
  if (row && row.workspaceId !== workspaceId) throw new AppError("not_found");
  return !!row;
}
