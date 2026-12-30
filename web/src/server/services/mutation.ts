import { and, eq, inArray, isNull, notInArray, sql, type SQL } from "drizzle-orm";
import { CHANNELS, wants, type Channel, type Kind } from "../../lib/notify";
import { addStep, isMove, lineOf, stepsOf, type Step } from "../../lib/steps";
import { background } from "../background";
import { db, t, type Tx } from "../db";
import type { Delivery, Role } from "../db/schema";
import { AppError, found } from "../errors";
import type { Ctx } from "./access";
import { dispatchAt, dispatchOutbox } from "./outbox";
import { quietSeconds } from "./server";

type Subject = { id: string; boardId: string };
type Line = Pick<typeof t.activities.$inferSelect, "id" | "cardId" | "actorId" | "type" | "data"> & { open: boolean };
/** However busy someone is on a card, others hear of it after this long. */
const LONGEST_WAIT = 120;
/** Still taking changes. The second to spare is for this transaction to end before the line is told. */
const isOpen = sql<boolean>`coalesce(${t.activities.closesAt} > clock_timestamp() + interval '1 second', false)`;
const lineColumns = { id: t.activities.id, cardId: t.activities.cardId, actorId: t.activities.actorId, type: t.activities.type, data: t.activities.data, open: isOpen };

export class Mutation {
  private touched = new Map<string, { scope: "card" | "board" | "workspace"; boardId?: string; cardId?: string }>();
  /** Lines of history somebody may have to hear about. */
  private news = new Map<number, Line>();
  private quiet?: number;
  /** When the first of what was written here is due to be told. */
  tellAt?: number;

  constructor(readonly tx: Tx, readonly ctx: Omit<Ctx, "role" | "userId"> & { userId: string | null }, readonly seq: number) {}

  touch(scope: "card" | "board" | "workspace", boardId?: string, cardId?: string) {
    this.touched.set(`${scope}:${boardId}:${cardId}`, { scope, boardId, cardId });
  }

  /**
   * Records what happened, makes it the card's latest state and bumps the card's version. Whoever follows the card is told.
   * What the same person does to a card shortly afterwards goes into the same line. `silent`: a line of its own that nobody is told about.
   */
  async activity(card: Subject, type: string, data: Record<string, unknown> = {}, set: Partial<typeof t.cards.$inferInsert> = {}, { silent = false } = {}) {
    const quiet = silent ? 0 : (this.quiet ??= await quietSeconds(this.tx));
    const [open] = quiet ? await this.tx.select(lineColumns).from(t.activities).innerJoin(t.cards, eq(t.cards.lastActivityId, t.activities.id)).where(and(
      eq(t.cards.id, card.id), isOpen, sql`${t.activities.actorId} is not distinct from ${this.ctx.userId}`, eq(t.activities.via, this.ctx.via), eq(t.activities.boardId, card.boardId))) : [];
    const steps = addStep(open ? stepsOf(open.type, open.data) : [], { type, data });
    if (steps.length) {
      const line = lineOf(steps);
      const [row] = open
        ? await this.tx.update(t.activities).set({ ...line, closesAt: sql`least(clock_timestamp() + make_interval(secs => ${quiet}), ${t.activities.createdAt} + make_interval(secs => ${Math.max(quiet, LONGEST_WAIT)}))` }).where(eq(t.activities.id, open.id)).returning(lineColumns)
        : await this.tx.insert(t.activities).values({
          workspaceId: this.ctx.workspaceId, boardId: card.boardId, cardId: card.id, actorId: this.ctx.userId, via: this.ctx.via, ...line,
          closesAt: quiet ? sql`clock_timestamp() + make_interval(secs => ${quiet})` : null,
        }).returning(lineColumns);
      if (!silent) this.news.set(row!.id, row!);
      await this.tx.update(t.cards).set({ ...set, lastActivityId: row!.id, lastActivityAt: new Date(), version: sql`${t.cards.version} + 1` }).where(eq(t.cards.id, card.id));
    } else {
      await this.tx.update(t.cards).set({ ...set, version: sql`${t.cards.version} + 1` }).where(eq(t.cards.id, card.id));
      if (open) await this.unsay(open);
    }
    this.touch("card", card.boardId, card.id);
  }

  /** Takes a line back as if it had not happened, and with it what has not been told yet. */
  private async unsay(line: Line) {
    this.news.delete(line.id);
    await this.tx.delete(t.activities).where(eq(t.activities.id, line.id));
    await this.tx.execute(sql`update cards c set last_activity_id = a.id, last_activity_at = coalesce(a.created_at, c.created_at)
      from (select 1) one left join lateral (select id, created_at from activities where card_id = ${line.cardId} order by id desc limit 1) a on true where c.id = ${line.cardId}`);
  }

  /** Corrects what the card's history says about one thing, named by its id. `null` takes the step out; a line that is left empty and can no longer be taken back becomes `otherwise`. */
  async correct(cardId: string, id: string, change: (step: Step) => Step | null, otherwise?: string) {
    const lines = await this.tx.select(lineColumns).from(t.activities).where(and(eq(t.activities.cardId, cardId), sql`${t.activities.data}::text like ${`%${id}%`}`));
    for (const line of lines) {
      if (!otherwise && !line.open) continue;
      const steps = stepsOf(line.type, line.data).map(change).filter((step) => step !== null);
      if (!steps.length && line.open) { await this.unsay(line); continue; }
      const next = steps.length ? lineOf(steps) : { type: otherwise!, data: {} };
      await this.tx.update(t.activities).set(next).where(eq(t.activities.id, line.id));
      if (line.open) this.news.set(line.id, { ...line, ...next });
    }
    return lines.some((line) => line.open);
  }

  /** Everyone doing or following the card. */
  async audience(cardId: string) {
    const rows = await this.tx.execute<{ user_id: string }>(sql`
      select user_id from card_assignees where card_id = ${cardId}
      union select user_id from card_watchers where card_id = ${cardId}`);
    return rows.rows.map((row) => row.user_id);
  }

  /** Those of them who can be told: not the one who did it, no closed account, and nobody who has blocked the one who did it. */
  private async listeners(userIds: Iterable<string>, actorId: string | null) {
    const targets = [...new Set(userIds)].filter((userId) => userId !== actorId);
    if (!targets.length) return [];
    return this.tx.select({ id: t.users.id, prefs: t.users.prefs }).from(t.users).where(and(inArray(t.users.id, targets), isNull(t.users.disabledAt),
      actorId ? sql`not exists (select 1 from user_blocks b where b.user_id = ${t.users.id} and b.blocked_id = ${actorId})` : undefined));
  }

  /** Something to be told at once and by itself. */
  async notify(userIds: Iterable<string>, card: Subject, type: Kind, data: Record<string, unknown>, dedupeKey: string) {
    const rows = (await this.listeners(userIds, this.ctx.userId)).map((person) => ({ userId: person.id, workspaceId: this.ctx.workspaceId, boardId: card.boardId, cardId: card.id, actorId: this.ctx.userId, type, data, dedupeKey, ...channels(person.prefs, [type]) })).filter(reaches);
    if (!rows.length) return;
    await this.tx.insert(t.notifications).values(rows).onConflictDoNothing();
    this.tellAt = 0;
  }

  /** Writes down what each person will hear about a line once it closes. Written anew with every change, so it is always the whole of it. */
  private async tell(line: Line) {
    const steps = stepsOf(line.type, line.data);
    const [card] = await this.tx.select({ boardId: t.cards.boardId }).from(t.cards).where(eq(t.cards.id, line.cardId));
    if (!card) return;
    const followers = new Set(await this.audience(line.cardId));
    const named = steps.flatMap((step) => (step.type === "card.assigned" ? step.data.ids : step.type === "comment.added" ? step.data.mentions : undefined) as string[] | undefined ?? []);
    const rows = [];
    for (const person of await this.listeners([...followers, ...named], line.actorId)) {
      const heard = steps.flatMap((step) => { const kind = kindFor(step, person.id, followers.has(person.id)); return kind && CHANNELS.some((channel) => wants(person.prefs, kind, channel)) ? [{ kind, step }] : []; });
      if (!heard.length) continue;
      rows.push({
        ...newsFrom(heard), ...channels(person.prefs, heard.map(({ kind }) => kind)), userId: person.id, activityId: line.id, readAt: null,
        workspaceId: this.ctx.workspaceId, boardId: card.boardId, cardId: line.cardId, actorId: line.actorId, createdAt: sql`coalesce((select closes_at from activities where id = ${line.id}), now())`,
      });
    }
    await this.tx.delete(t.notifications).where(and(eq(t.notifications.activityId, line.id), rows.length ? notInArray(t.notifications.userId, rows.map((row) => row.userId)) : undefined));
    if (!rows.length) return;
    const again = Object.fromEntries((["type", "data", "listed", "email", "push", "readAt", "boardId", "createdAt"] as const).map((key) => [key, sql.raw(`excluded."${t.notifications[key].name}"`)]));
    const [told] = await this.tx.insert(t.notifications).values(rows).onConflictDoUpdate({ target: [t.notifications.activityId, t.notifications.userId], set: again }).returning({ at: t.notifications.createdAt });
    this.tellAt = Math.min(this.tellAt ?? Infinity, told!.at.getTime());
  }

  async flush() {
    for (const line of this.news.values()) await this.tell(line);
    if (!this.touched.size) return;
    await this.tx.insert(t.changes).values([...this.touched.values()].map((change) => ({
      workspaceId: this.ctx.workspaceId, seq: this.seq, ...change,
    })));
  }
}

const channels = (prefs: Record<string, unknown>, kinds: Kind[]) => {
  const any = (channel: Channel) => kinds.some((kind) => wants(prefs, kind, channel));
  return { listed: any("app"), email: (any("email") ? "pending" : "none") as Delivery, push: (any("push") ? "pending" : "none") as Delivery };
};
const reaches = (row: { listed: boolean; email: Delivery; push: Delivery }) => row.listed || row.email === "pending" || row.push === "pending";

/** What a step is to this person, if it is news to them at all. */
function kindFor({ type, data }: Step, userId: string, follows: boolean): Kind | null {
  if (type === "card.assigned") return data.ids?.includes(userId) ? "assigned" : null;
  if (type === "comment.added" && data.mentions?.includes(userId)) return "mentioned";
  if (!follows) return null;
  if (type === "comment.added") return "commented";
  if (isMove(type)) return "moved";
  return ["card.due", "card.archived", "card.restored", "file.added"].includes(type) ? "updated" : null;
}

/** One notification out of everything heard: what speaks to the person directly comes first, the words of the last comment go along. */
function newsFrom(heard: { kind: Kind; step: Step }[]) {
  const main = heard.find(({ kind }) => kind === "assigned") ?? heard.find(({ kind }) => kind === "mentioned") ?? heard[0]!;
  const said = main.kind === "mentioned" ? main.step.data : heard.findLast(({ step }) => step.type === "comment.added")?.step.data;
  const words = said ? { commentId: said.commentId, excerpt: said.excerpt } : main.step.data.subtaskId ? { excerpt: main.step.data.title } : {};
  const also = heard.filter((item) => item !== main).map(({ step }) => step);
  return {
    type: main.kind === "moved" && main.step.type === "card.completed" ? "completed" : main.kind as string,
    data: { ...main.step.data, ...(main.kind === "updated" ? { activity: main.step.type } : {}), ...words, ...(also.length ? { also } : {}) } as Record<string, unknown>,
  };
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
  let tellAt: number | undefined;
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
    tellAt = m.tellAt;
    return value;
  });
  if (tellAt !== undefined) { if (tellAt > Date.now()) dispatchAt(tellAt); else background("outbox", dispatchOutbox); }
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
