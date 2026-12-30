import { and, asc, desc, eq, gte, inArray, lt, sql, type SQL } from "drizzle-orm";
import { brief } from "../../lib/brief";
import { EVENT_KINDS, moveType, type EventKind, type Step } from "../../lib/steps";
import { hashToken as digest } from "../crypto";
import { db, t, type Tx } from "../db";
import { AppError, found } from "../errors";
import type { Ctx } from "./access";
import { discard, keysUnder } from "./files";
import { already, cancelReminders, mutate, type Mutation } from "./mutation";
import { positionBefore } from "./position";

export type CardSummary = {
  id: string; number: number; title: string; boardId: string; columnId: string; version: number; hasDescription: boolean; /** What the description starts with, as plain text. */ excerpt: string;
  startAt: string | null; dueAt: string | null; dueHasTime: boolean; completedAt: string | null; archivedAt: string | null;
  lastActivityAt: string; lastMovedAt: string; createdAt: string; createdBy: string | null;
  organizationId: string | null; contactId: string | null;
  labelIds: string[]; assigneeIds: string[]; watcherIds: string[];
  subtasksDone: number; subtasksTotal: number; commentCount: number; fileCount: number;
  lastActivity: { type: string; data: Record<string, unknown>; actorId: string | null; actor: string | null } | null;
};

export type CardFilter = {
  q?: string; boardIds?: string[]; columnId?: string; /** User ids, or "none" for cards nobody does. */ assigneeIds?: string[]; watcherId?: string; /** Does it, follows it or has a part of it to do. */ involvedId?: string; labelIds?: string[];
  organizationIds?: string[]; status?: "open" | "done" | "cancelled" | "all"; due?: "overdue" | "today" | "week" | "none" | "any";
  dueFrom?: Date; dueTo?: Date; staleDays?: number; archived?: boolean; ids?: string[];
  sort?: "activity" | "completed" | "moved" | "due" | "created" | "title" | "position"; limit?: number; offset?: number; timeZone?: string;
};

/** People whose words the reader has asked not to see. */
const hidden = (ctx: Ctx) => sql`(select b.blocked_id from user_blocks b where b.user_id = ${ctx.userId})`;
/** A line of theirs: what it is called, without words. */
const unheard = (type: SQL, data: SQL) => sql`(${data} - 'also') || case when ${type} = 'comment.added' then '{"excerpt":"…"}'::jsonb else '{}'::jsonb end`;

/** Case and accent folding that treats Turkish İ, I, ı, i alike, so "istanbul" finds "İSTANBUL". */
export const fold = (value: SQL | string) => sql`lower(translate(${value}, 'İIıŞşĞğÜüÖöÇç', 'iiissgguuoocc'))`;
export const escapeLike = (text: string) => text.replace(/[\\%_]/g, "\\$&");

const SORT: Record<NonNullable<CardFilter["sort"]>, SQL> = {
  activity: sql`c.last_activity_at desc`, completed: sql`c.completed_at desc nulls last`, moved: sql`c.last_moved_at desc`, due: sql`c.due_at asc nulls last, c.last_activity_at desc`,
  created: sql`c.created_at desc`, title: sql`c.title collate "tr-x-icu" asc`, position: sql`c.position asc`,
};

export async function listCards(ctx: Ctx, filter: CardFilter, tx: Tx | typeof db = db) {
  const zone = filter.timeZone ?? "Europe/Istanbul";
  const where: SQL[] = [sql`c.workspace_id = ${ctx.workspaceId}`, sql`b.archived_at is null`];
  where.push(filter.archived ? sql`c.archived_at is not null` : sql`c.archived_at is null`);
  if (filter.ids) where.push(filter.ids.length ? sql`c.id in ${filter.ids}` : sql`false`);
  if (filter.boardIds?.length) where.push(sql`c.board_id in ${filter.boardIds}`);
  if (filter.columnId) where.push(sql`c.column_id = ${filter.columnId}`);
  if (filter.organizationIds?.length) where.push(sql`c.organization_id in ${filter.organizationIds}`);
  if (filter.assigneeIds?.length) {
    const people = filter.assigneeIds.filter((id) => id !== "none");
    const any: SQL[] = people.length ? [sql`exists (select 1 from card_assignees a where a.card_id = c.id and a.user_id in ${people})`] : [];
    if (people.length < filter.assigneeIds.length) any.push(sql`not exists (select 1 from card_assignees a where a.card_id = c.id)`);
    where.push(sql`(${sql.join(any, sql` or `)})`);
  }
  if (filter.watcherId) where.push(sql`exists (select 1 from card_watchers w where w.card_id = c.id and w.user_id = ${filter.watcherId})`);
  if (filter.involvedId) where.push(sql`(exists (select 1 from card_assignees a where a.card_id = c.id and a.user_id = ${filter.involvedId}) or exists (select 1 from card_watchers w where w.card_id = c.id and w.user_id = ${filter.involvedId})
    or exists (select 1 from subtasks x where x.card_id = c.id and x.assignee_id = ${filter.involvedId}))`);
  if (filter.labelIds?.length) where.push(sql`exists (select 1 from card_labels l where l.card_id = c.id and l.label_id in ${filter.labelIds})`);
  if (filter.status === "open") where.push(sql`col.kind = 'normal'`);
  if (filter.status === "done") where.push(sql`col.kind = 'done'`);
  if (filter.status === "cancelled") where.push(sql`col.kind = 'cancelled'`);
  const today = sql`date_trunc('day', now() at time zone ${zone})`;
  const due = sql`(c.due_at at time zone ${zone})`;
  // A date without a time is late only once its day is over.
  if (filter.due === "overdue") where.push(sql`col.kind = 'normal' and case when c.due_has_time then c.due_at < now() else ${due} < ${today} end`);
  if (filter.due === "today") where.push(sql`${due} >= ${today} and ${due} < ${today} + interval '1 day'`);
  if (filter.due === "week") where.push(sql`${due} >= ${today} and ${due} < ${today} + interval '7 days'`);
  if (filter.due === "none") where.push(sql`c.due_at is null`);
  if (filter.due === "any") where.push(sql`c.due_at is not null`);
  if (filter.dueFrom) where.push(sql`c.due_at >= ${filter.dueFrom.toISOString()}`);
  if (filter.dueTo) where.push(sql`coalesce(c.start_at, c.due_at) < ${filter.dueTo.toISOString()}`);
  if (filter.staleDays) where.push(sql`col.kind = 'normal' and c.last_activity_at < now() - make_interval(days => ${filter.staleDays})`);
  if (filter.q?.trim()) {
    const number = filter.q.trim().match(/^#?(\d+)$/)?.[1];
    for (const word of filter.q.trim().split(/\s+/).slice(0, 8)) {
      const like = sql`${fold(sql`${`%${escapeLike(word)}%`}::text`)}`;
      where.push(sql`(${fold(sql`c.title`)} like ${like} or ${fold(sql`c.description`)} like ${like} or ${fold(sql`coalesce(o.name, '')`)} like ${like}
        or exists (select 1 from card_labels cl join labels l on l.id = cl.label_id where cl.card_id = c.id and ${fold(sql`l.name`)} like ${like})
        ${number ? sql`or c.number = ${Number(number) % 2147483647}` : sql``})`);
    }
  }
  const { rows } = await tx.execute<CardSummary & { total: number }>(sql`
    select c.id, c.number, c.title, c.board_id "boardId", c.column_id "columnId", c.version, c.description <> '' "hasDescription", left(c.description, 800) excerpt,
      c.start_at "startAt", c.due_at "dueAt", c.due_has_time "dueHasTime", c.completed_at "completedAt", c.archived_at "archivedAt",
      c.last_activity_at "lastActivityAt", c.last_moved_at "lastMovedAt", c.created_at "createdAt", c.created_by "createdBy",
      c.organization_id "organizationId", c.contact_id "contactId",
      array(select label_id::text from card_labels x where x.card_id = c.id) "labelIds",
      array(select user_id::text from card_assignees x where x.card_id = c.id) "assigneeIds",
      array(select user_id::text from card_watchers x where x.card_id = c.id) "watcherIds",
      (select count(*)::int from subtasks x where x.card_id = c.id and x.done_at is not null) "subtasksDone",
      (select count(*)::int from subtasks x where x.card_id = c.id) "subtasksTotal",
      (select count(*)::int from comments x where x.card_id = c.id and (x.author_id is null or x.author_id not in ${hidden(ctx)})) "commentCount",
      (select count(*)::int from attachments x where x.card_id = c.id and x.status = 'ready') "fileCount",
      case when a.id is null then null else jsonb_build_object('type', a.type, 'data', case when a.actor_id in ${hidden(ctx)} then ${unheard(sql`a.type`, sql`a.data`)} else a.data end, 'actorId', a.actor_id, 'actor', u.name) end "lastActivity",
      count(*) over ()::int total
    from cards c
    join boards b on b.id = c.board_id
    join columns col on col.id = c.column_id
    left join organizations o on o.id = c.organization_id
    left join activities a on a.id = c.last_activity_id
    left join users u on u.id = a.actor_id
    where ${sql.join(where, sql` and `)}
    order by ${SORT[filter.sort ?? "activity"]}, c.id
    limit ${Math.min(filter.limit ?? 100, 1000)} offset ${filter.offset ?? 0}`);
  return { total: rows[0]?.total ?? 0, cards: rows.map(({ total: _, ...card }) => ({ ...card, excerpt: brief(card.excerpt) }) as CardSummary) };
}

export async function getCard(ctx: Ctx, id: string) {
  const { cards: [summary] } = await listCards(ctx, { ids: [id] });
  const card = found(summary ?? (await listCards(ctx, { ids: [id], archived: true })).cards[0]);
  const [detail] = await db.select({ description: t.cards.description, remindMinutes: t.cards.remindMinutes }).from(t.cards).where(eq(t.cards.id, id));
  const [subtasks, comments, files, activity] = await Promise.all([
    db.select({ id: t.subtasks.id, title: t.subtasks.title, doneAt: t.subtasks.doneAt, assigneeId: t.subtasks.assigneeId, dueAt: t.subtasks.dueAt })
      .from(t.subtasks).where(eq(t.subtasks.cardId, id)).orderBy(asc(t.subtasks.position)),
    db.select({ id: t.comments.id, authorId: t.comments.authorId, author: t.users.name, isAi: t.comments.isAi, body: t.comments.body, editedAt: t.comments.editedAt, createdAt: t.comments.createdAt })
      .from(t.comments).leftJoin(t.users, eq(t.users.id, t.comments.authorId)).where(and(eq(t.comments.cardId, id), sql`(${t.comments.authorId} is null or ${t.comments.authorId} not in ${hidden(ctx)})`)).orderBy(desc(t.comments.createdAt)),
    db.select({ id: t.attachments.id, name: t.attachments.name, mime: t.attachments.mime, size: t.attachments.size, uploaderId: t.attachments.uploaderId, createdAt: t.attachments.createdAt })
      .from(t.attachments).where(and(eq(t.attachments.cardId, id), eq(t.attachments.status, "ready"))).orderBy(desc(t.attachments.createdAt)),
    listActivity(ctx, { cardId: id, limit: 100 }),
  ]);
  return { ...card, ...detail, subtasks, comments, files, activity };
}

export type ActivityFilter = {
  cardId?: string; boardId?: string; /** What the reader did, or what others did on the cards the reader follows. */ of?: "mine" | "followed"; before?: number; limit?: number;
  boardIds?: string[]; actorIds?: string[]; kinds?: EventKind[]; from?: Date; /** Not included. */ to?: Date; /** In the card's title, in what was written, and in the names of what was touched. */ q?: string;
};
export async function listActivity(ctx: Ctx, filter: ActivityFilter) {
  // What the reader may see of it. Searching looks at the same, so that it finds nothing of those they have blocked.
  const seen = sql<Record<string, unknown>>`case when ${t.activities.actorId} in ${hidden(ctx)} then ${unheard(sql`${t.activities.type}`, sql`${t.activities.data}`)} else ${t.activities.data} end`;
  const kinds = filter.kinds?.flatMap((kind) => EVENT_KINDS[kind] as readonly string[]);
  const words = filter.q?.trim().split(/\s+/).filter(Boolean).slice(0, 8) ?? [];
  const has = (text: SQL, word: string) => sql`${fold(text)} like ${fold(sql`${`%${escapeLike(word)}%`}::text`)}`;
  return db.select({
    id: t.activities.id, type: t.activities.type, data: seen,
    via: t.activities.via, createdAt: t.activities.createdAt,
    actorId: t.activities.actorId, actor: t.users.name, cardId: t.activities.cardId, boardId: t.activities.boardId,
    cardTitle: t.cards.title, cardNumber: t.cards.number,
  }).from(t.activities).innerJoin(t.cards, eq(t.cards.id, t.activities.cardId)).leftJoin(t.users, eq(t.users.id, t.activities.actorId))
    .where(and(
      eq(t.activities.workspaceId, ctx.workspaceId),
      filter.cardId ? eq(t.activities.cardId, filter.cardId) : undefined,
      // Where it happened and where the card is now: a card that has left a board takes its title with it.
      filter.boardId ? and(eq(t.activities.boardId, filter.boardId), eq(t.cards.boardId, filter.boardId)) : undefined,
      filter.boardIds?.length ? and(inArray(t.activities.boardId, filter.boardIds), eq(t.cards.boardId, t.activities.boardId)) : undefined,
      filter.of === "mine" ? eq(t.activities.actorId, ctx.userId) : undefined,
      filter.of === "followed" ? sql`${t.activities.actorId} is distinct from ${ctx.userId} and exists (select 1 from card_watchers w where w.card_id = ${t.activities.cardId} and w.user_id = ${ctx.userId})` : undefined,
      filter.actorIds?.length ? inArray(t.activities.actorId, filter.actorIds) : undefined,
      filter.from ? gte(t.activities.createdAt, filter.from) : undefined,
      filter.to ? lt(t.activities.createdAt, filter.to) : undefined,
      // One line can hold several steps.
      kinds?.length ? sql`(${inArray(t.activities.type, kinds)} or exists (select 1 from jsonb_path_query(${seen}, '$.also[*].type') step where step #>> '{}' in ${kinds}))` : undefined,
      ...words.map((word) => sql`(${has(sql`${t.cards.title}`, word)}
        or exists (select 1 from jsonb_path_query(${seen}, '$.** ? (@.type() == "object").keyvalue() ? (@.key == "excerpt" || @.key == "title" || @.key == "name" || @.key == "names" || @.key == "fromName" || @.key == "toName" || (@.key == "to" && !(@.value like_regex "^[0-9a-f-]{36}$"))).value') said where ${has(sql`said #>> '{}'`, word)})
        or exists (select 1 from comments x where x.card_id = ${t.activities.cardId} and (x.author_id is null or x.author_id not in ${hidden(ctx)}) and ${has(sql`x.body`, word)}
          and x.id::text in (select id #>> '{}' from jsonb_path_query(${seen}, '$.**.commentId') id)))`),
      filter.before ? sql`${t.activities.id} < ${filter.before}` : undefined,
    )).orderBy(desc(t.activities.id)).limit(Math.min(filter.limit ?? 40, 200));
}

/** Loads a card for writing. Inside `mutate`, so nothing can change it before the transaction ends. */
async function own(m: Mutation, id: string) {
  return found((await m.tx.select().from(t.cards).where(and(eq(t.cards.workspaceId, m.ctx.workspaceId), eq(t.cards.id, id))))[0]);
}

async function columnOf(m: Mutation, id: string) {
  return found((await m.tx.select().from(t.columns).where(and(eq(t.columns.workspaceId, m.ctx.workspaceId), eq(t.columns.id, id))))[0]);
}

async function assertMembers(m: Mutation, ids: string[]) {
  if (!ids.length) return [];
  const rows = await m.tx.select({ id: t.users.id, name: t.users.name }).from(t.members).innerJoin(t.users, eq(t.users.id, t.members.userId))
    .where(and(eq(t.members.workspaceId, m.ctx.workspaceId), inArray(t.members.userId, ids)));
  if (rows.length !== new Set(ids).size) throw new AppError("invalid", "Not a member of this workspace");
  return rows;
}

const cardPositions = (tx: Tx, columnId: string, except?: string) => tx.select({ id: t.cards.id, position: t.cards.position }).from(t.cards)
  .where(and(eq(t.cards.columnId, columnId), except ? sql`${t.cards.id} <> ${except}` : undefined)).orderBy(asc(t.cards.position));

export type NewCard = {
  id?: string; boardId?: string; columnId?: string; title: string; description?: string; top?: boolean;
  assigneeIds?: string[]; labelIds?: string[]; dueAt?: Date | null; dueHasTime?: boolean; remindMinutes?: number | null; organizationId?: string | null; contactId?: string | null;
};

const remindAtOf = (dueAt: Date | null | undefined, minutes: number | null | undefined) => (dueAt && minutes != null ? new Date(dueAt.getTime() - minutes * 60_000) : null);

export async function createCard(ctx: Ctx, input: NewCard) {
  return mutate(ctx, async (m) => {
    if (input.id) {
      // A retried request carries the same id: answer with the card it already made.
      const [existing] = await m.tx.select({ id: t.cards.id, number: t.cards.number, workspaceId: t.cards.workspaceId }).from(t.cards).where(eq(t.cards.id, input.id));
      if (existing) return found(existing.workspaceId === ctx.workspaceId ? { id: existing.id, number: existing.number } : null);
    }
    const column = input.columnId ? await columnOf(m, input.columnId) : found((await m.tx.select().from(t.columns)
      .where(and(eq(t.columns.workspaceId, ctx.workspaceId), eq(t.columns.boardId, found(input.boardId))))
      // Finished columns can stand first too, but new work never starts in one.
      .orderBy(sql`${t.columns.kind} <> 'normal'`, asc(t.columns.position)).limit(1))[0]);
    const rows = await cardPositions(m.tx, column.id);
    const [{ number }] = await m.tx.update(t.workspaces).set({ cardCounter: sql`${t.workspaces.cardCounter} + 1` })
      .where(eq(t.workspaces.id, ctx.workspaceId)).returning({ number: t.workspaces.cardCounter });
    const [card] = await m.tx.insert(t.cards).values({
      id: input.id, workspaceId: ctx.workspaceId, boardId: column.boardId, columnId: column.id, number, title: input.title,
      description: input.description ?? "", position: positionBefore(rows, input.top ? rows[0]?.id : null), createdBy: ctx.userId,
      completedAt: column.kind === "done" ? new Date() : null, dueAt: input.dueAt, dueHasTime: input.dueHasTime ?? false,
      remindMinutes: input.dueAt ? input.remindMinutes : null, remindAt: remindAtOf(input.dueAt, input.remindMinutes),
      ...(await relation(m, input.organizationId, input.contactId)),
    }).returning();
    // Whoever opens a job follows it.
    await m.tx.insert(t.watchers).values({ workspaceId: ctx.workspaceId, cardId: card.id, userId: ctx.userId });
    await m.activity(card, "card.created", { title: card.title });
    if (input.labelIds?.length) await setLabels(m, card, input.labelIds);
    if (input.assigneeIds?.length) await setAssignees(m, card, input.assigneeIds);
    return { id: card.id, number };
  });
}

/** Checks that institution and person belong together and to this workspace. Someone without an institution fits any card. */
async function relation(m: Mutation, organizationId?: string | null, contactId?: string | null) {
  const contact = contactId ? found((await m.tx.select().from(t.contacts).where(and(eq(t.contacts.workspaceId, m.ctx.workspaceId), eq(t.contacts.id, contactId))))[0]) : null;
  if (contact?.organizationId) {
    if (organizationId && contact.organizationId !== organizationId) throw new AppError("invalid", "The contact belongs to another institution");
    return { organizationId: contact.organizationId, contactId: contact.id };
  }
  if (organizationId) found((await m.tx.select({ id: t.organizations.id }).from(t.organizations).where(and(eq(t.organizations.workspaceId, m.ctx.workspaceId), eq(t.organizations.id, organizationId))))[0]);
  if (organizationId || contact) return { organizationId: organizationId ?? null, contactId: contact?.id ?? null };
  return organizationId === null ? { organizationId: null, contactId: null } : contactId === null ? { contactId: null } : {};
}

export type CardPatch = {
  title?: string; description?: string; /** The text the writer started from; if it is no longer there, nothing is overwritten. */ descriptionWas?: string; startAt?: Date | null; dueAt?: Date | null; dueHasTime?: boolean; remindMinutes?: number | null;
  organizationId?: string | null; contactId?: string | null; archived?: boolean;
  assigneeIds?: string[]; watcherIds?: string[]; labelIds?: string[]; watching?: boolean;
  /** One person or label at a time, so two people editing at once both get their way. */
  assign?: string[]; unassign?: string[]; addLabels?: string[]; removeLabels?: string[];
};

export const updateCard = (ctx: Ctx, id: string, patch: CardPatch) => mutate(ctx, async (m) => {
  const card = await own(m, id);

  if (patch.title !== undefined && patch.title !== card.title) {
    await m.activity(card, "card.renamed", { from: card.title, to: patch.title, was: card.title }, { title: patch.title });
  }
  if (patch.description !== undefined && patch.description !== card.description) {
    if (patch.descriptionWas !== undefined && patch.descriptionWas !== card.description) throw new AppError("conflict", "The description changed", { description: card.description });
    await m.activity(card, "card.described", { was: digest(card.description), now: digest(patch.description) }, { description: patch.description });
  }
  const dateTouched = (["startAt", "dueAt", "dueHasTime", "remindMinutes"] as const).some((key) => patch[key] !== undefined);
  if (dateTouched) {
    const dueAt = patch.dueAt === undefined ? card.dueAt : patch.dueAt;
    const dueHasTime = patch.dueHasTime ?? card.dueHasTime;
    const remindMinutes = patch.remindMinutes === undefined ? card.remindMinutes : patch.remindMinutes;
    const startAt = patch.startAt === undefined ? card.startAt : patch.startAt;
    if (startAt && dueAt && startAt > dueAt) throw new AppError("invalid", "The start is after the end");
    const remindAt = remindAtOf(dueAt, remindMinutes);
    if (remindAt?.getTime() !== card.remindAt?.getTime()) await cancelReminders(m.tx, id);
    const set = { startAt, dueAt, dueHasTime, remindMinutes, remindAt };
    if (dueAt?.getTime() !== card.dueAt?.getTime() || dueHasTime !== card.dueHasTime) {
      const was = { dueAt: card.dueAt?.toISOString() ?? null, hasTime: card.dueHasTime };
      await m.activity(card, "card.due", { dueAt: dueAt?.toISOString() ?? null, hasTime: dueHasTime, was }, set);
    } else {
      await m.tx.update(t.cards).set({ ...set, version: sql`${t.cards.version} + 1` }).where(eq(t.cards.id, id));
      m.touch("card", card.boardId, id);
    }
  }
  if (patch.organizationId !== undefined || patch.contactId !== undefined) {
    const organizationId = patch.organizationId === undefined ? card.organizationId : patch.organizationId;
    let contactId = patch.contactId;
    if (contactId === undefined && card.contactId) {
      // Only the institution changes: its own people stay behind with it, someone without an institution stays on the card.
      const [person] = await m.tx.select({ organizationId: t.contacts.organizationId }).from(t.contacts).where(eq(t.contacts.id, card.contactId));
      if (person && (!person.organizationId || person.organizationId === organizationId)) contactId = card.contactId;
    }
    const set = await relation(m, organizationId, contactId);
    if (set.organizationId !== undefined && set.organizationId !== card.organizationId) {
      const [organization] = set.organizationId ? await m.tx.select({ name: t.organizations.name }).from(t.organizations).where(eq(t.organizations.id, set.organizationId)) : [];
      await m.activity(card, "card.organization", { name: organization?.name ?? null, id: set.organizationId, was: card.organizationId }, set);
    } else {
      await m.tx.update(t.cards).set({ ...set, version: sql`${t.cards.version} + 1` }).where(eq(t.cards.id, id));
      m.touch("card", card.boardId, id);
    }
  }
  const merged = (now: string[], add: string[] = [], remove: string[] = []) => [...new Set([...now, ...add])].filter((value) => !remove.includes(value));
  if (patch.addLabels || patch.removeLabels) patch.labelIds = merged((await m.tx.select({ id: t.cardLabels.labelId }).from(t.cardLabels).where(eq(t.cardLabels.cardId, id))).map((row) => row.id), patch.addLabels, patch.removeLabels);
  if (patch.assign || patch.unassign) patch.assigneeIds = merged((await m.tx.select({ id: t.assignees.userId }).from(t.assignees).where(eq(t.assignees.cardId, id))).map((row) => row.id), patch.assign, patch.unassign);
  if (patch.labelIds) await setLabels(m, card, patch.labelIds);
  if (patch.assigneeIds) await setAssignees(m, card, patch.assigneeIds);
  if (patch.watcherIds) {
    await assertMembers(m, patch.watcherIds);
    await m.tx.delete(t.watchers).where(eq(t.watchers.cardId, id));
    if (patch.watcherIds.length) await m.tx.insert(t.watchers).values([...new Set(patch.watcherIds)].map((userId) => ({ workspaceId: ctx.workspaceId, cardId: id, userId })));
    m.touch("card", card.boardId, id);
  }
  if (patch.watching !== undefined) {
    if (patch.watching) await m.tx.insert(t.watchers).values({ workspaceId: ctx.workspaceId, cardId: id, userId: ctx.userId }).onConflictDoNothing();
    else await m.tx.delete(t.watchers).where(and(eq(t.watchers.cardId, id), eq(t.watchers.userId, ctx.userId)));
    m.touch("card", card.boardId, id);
  }
  if (patch.archived !== undefined && patch.archived !== !!card.archivedAt) {
    const type = patch.archived ? "card.archived" : "card.restored";
    await m.activity(card, type, {}, { archivedAt: patch.archived ? new Date() : null });
    if (patch.archived) await cancelReminders(m.tx, id);
  }
});

async function setLabels(m: Mutation, card: { id: string; boardId: string }, labelIds: string[]) {
  const ids = [...new Set(labelIds)];
  if (ids.length) {
    const rows = await m.tx.select({ id: t.labels.id }).from(t.labels).where(and(eq(t.labels.workspaceId, m.ctx.workspaceId), inArray(t.labels.id, ids)));
    if (rows.length !== ids.length) throw new AppError("not_found");
  }
  await m.tx.delete(t.cardLabels).where(eq(t.cardLabels.cardId, card.id));
  if (ids.length) await m.tx.insert(t.cardLabels).values(ids.map((labelId) => ({ workspaceId: m.ctx.workspaceId, cardId: card.id, labelId })));
  m.touch("card", card.boardId, card.id);
}

async function setAssignees(m: Mutation, card: { id: string; boardId: string }, userIds: string[]) {
  const people = await assertMembers(m, userIds);
  const before = await m.tx.select({ id: t.users.id, name: t.users.name }).from(t.assignees).innerJoin(t.users, eq(t.users.id, t.assignees.userId)).where(eq(t.assignees.cardId, card.id));
  const added = people.filter((person) => !before.some((row) => row.id === person.id));
  const removed = before.filter((person) => !people.some((row) => row.id === person.id));
  if (removed.length) {
    await m.tx.delete(t.assignees).where(and(eq(t.assignees.cardId, card.id), inArray(t.assignees.userId, removed.map((person) => person.id))));
    await m.activity(card, "card.unassigned", { ids: removed.map((person) => person.id), names: removed.map((person) => person.name) });
  }
  if (added.length) {
    await m.tx.insert(t.assignees).values(added.map((person) => ({ workspaceId: m.ctx.workspaceId, cardId: card.id, userId: person.id })));
    await m.activity(card, "card.assigned", { ids: added.map((person) => person.id), names: added.map((person) => person.name) });
  }
}

/**
 * `beforeId` is the card it should sit above; null puts it at the end. `fromColumnId` is where the person saw it, `version`
 * the exact state an undo is based on: when either is outdated the move is refused, so nobody overwrites a colleague's.
 * The answer says where the card stood, which is all an undo needs.
 */
export const moveCard = (ctx: Ctx, id: string, input: { columnId: string; beforeId?: string | null; version?: number; fromColumnId?: string }) => mutate(ctx, async (m) => {
  const card = await own(m, id);
  if ((input.version !== undefined && input.version !== card.version) || (input.fromColumnId && input.fromColumnId !== card.columnId)) throw new AppError("conflict", "The card changed", { version: card.version });
  const [from, to] = [await columnOf(m, card.columnId), await columnOf(m, input.columnId)];
  const line = await cardPositions(m.tx, from.id);
  const was = { columnId: from.id, beforeId: line[line.findIndex((row) => row.id === id) + 1]?.id ?? null };
  if (input.beforeId === id) return { version: card.version, was };
  const rows = await cardPositions(m.tx, to.id, id);
  // The neighbour may have just left the column; the end is then the honest place.
  const beforeId = input.beforeId && rows.some((row) => row.id === input.beforeId) ? input.beforeId : null;
  const position = positionBefore(rows, beforeId);
  if (from.id === to.id) {
    await m.tx.update(t.cards).set({ position, version: sql`${t.cards.version} + 1` }).where(eq(t.cards.id, id));
    m.touch("card", card.boardId, id);
    return { version: card.version + 1, was };
  }
  const data = { from: from.id, to: to.id, fromName: from.name, toName: to.name, fromKind: from.kind, toKind: to.kind };
  await m.activity(card, moveType(from.kind, to.kind), data, {
    boardId: to.boardId, columnId: to.id, position, lastMovedAt: new Date(),
    completedAt: to.kind === "done" ? card.completedAt ?? new Date() : null,
  });
  if (to.boardId !== card.boardId) m.touch("card", to.boardId, id);
  if (to.kind !== "normal") await cancelReminders(m.tx, id);
  return { version: card.version + 1, was };
});

export const deleteCard = (ctx: Ctx, id: string) => mutate(ctx, async (m) => {
  const card = await own(m, id);
  // Deleting is final, so it is only possible from the archive.
  if (!card.archivedAt) throw new AppError("conflict", "Archive the card first");
  await discard(m.tx, await keysUnder(m.tx, eq(t.attachments.cardId, id)));
  await m.tx.delete(t.cards).where(eq(t.cards.id, id));
  m.touch("card", card.boardId, id);
});

export const addSubtask = (ctx: Ctx, cardId: string, { id, title }: { id?: string; title: string }) => mutate(ctx, async (m) => {
  const card = await own(m, cardId);
  if (await already(m.tx, t.subtasks, ctx.workspaceId, id)) return { id: id! };
  const rows = await m.tx.select({ id: t.subtasks.id, position: t.subtasks.position }).from(t.subtasks).where(eq(t.subtasks.cardId, cardId)).orderBy(asc(t.subtasks.position));
  const [subtask] = await m.tx.insert(t.subtasks).values({ id, workspaceId: ctx.workspaceId, cardId, title, position: positionBefore(rows, null) }).returning({ id: t.subtasks.id });
  await m.activity(card, "subtask.added", { id: subtask.id, title });
  return subtask;
});

export const updateSubtask = (ctx: Ctx, cardId: string, id: string, patch: { title?: string; done?: boolean; assigneeId?: string | null; beforeId?: string | null }) =>
  mutate(ctx, async (m) => {
    const card = await own(m, cardId);
    const rows = await m.tx.select().from(t.subtasks).where(eq(t.subtasks.cardId, cardId)).orderBy(asc(t.subtasks.position));
    const subtask = found(rows.find((row) => row.id === id));
    const set: Partial<typeof t.subtasks.$inferInsert> = {};
    if (patch.title !== undefined) set.title = patch.title;
    if (patch.done !== undefined) set.doneAt = patch.done ? new Date() : null;
    if (patch.assigneeId !== undefined) {
      if (patch.assigneeId) await assertMembers(m, [patch.assigneeId]);
      set.assigneeId = patch.assigneeId;
    }
    if (patch.beforeId !== undefined) set.position = positionBefore(rows.filter((row) => row.id !== id), patch.beforeId);
    if (!Object.keys(set).length) return;
    await m.tx.update(t.subtasks).set(set).where(eq(t.subtasks.id, id));
    if (patch.done !== undefined && patch.done !== !!subtask.doneAt) await m.activity(card, patch.done ? "subtask.done" : "subtask.undone", { id, title: patch.title ?? subtask.title });
    else m.touch("card", card.boardId, cardId);
    if (patch.assigneeId !== undefined && patch.assigneeId !== subtask.assigneeId) {
      const people = patch.assigneeId ? await assertMembers(m, [patch.assigneeId]) : [];
      await m.activity(card, "card.assigned", { subtaskId: id, title: patch.title ?? subtask.title, was: subtask.assigneeId, ids: people.map((person) => person.id), names: people.map((person) => person.name) });
    }
  });

export const deleteSubtask = (ctx: Ctx, cardId: string, id: string) => mutate(ctx, async (m) => {
  const card = await own(m, cardId);
  found((await m.tx.delete(t.subtasks).where(and(eq(t.subtasks.cardId, cardId), eq(t.subtasks.id, id))).returning({ id: t.subtasks.id }))[0]);
  // Added and deleted in one go: it was never there.
  await m.correct(cardId, id, (step) => (step.data.id === id || step.data.subtaskId === id ? null : step));
  m.touch("card", card.boardId, cardId);
});

/** Mentions are stored as @[Name](user-id), so a rename or a shared first name never points at the wrong person. */
export const MENTION = /@\[([^\]]+)\]\(([0-9a-f-]{36}|panok)\)/g;
export const plainText = (body: string) => body.replace(MENTION, "@$1");
const excerpt = (body: string) => { const text = plainText(body).replace(/\s+/g, " ").trim(); return text.length > 140 ? `${text.slice(0, 139)}…` : text; };

async function mentioned(m: Mutation, body: string) {
  const named = [...new Set([...body.matchAll(MENTION)].map((match) => match[2]).filter((id) => id !== "panok"))];
  return named.length ? (await m.tx.select({ id: t.members.userId }).from(t.members)
    .where(and(eq(t.members.workspaceId, m.ctx.workspaceId), inArray(t.members.userId, named)))).map((person) => person.id) : [];
}

export async function addComment(ctx: Ctx, cardId: string, body: string, options: { ai?: boolean; id?: string } = {}) {
  return mutate(options.ai ? { ...ctx, key: undefined, via: "ai", userId: null } : ctx, async (m) => {
    const card = await own(m, cardId);
    if (await already(m.tx, t.comments, ctx.workspaceId, options.id)) return { id: options.id!, asksAssistant: false };
    const mentions = options.ai ? [] : await mentioned(m, body);
    const [comment] = await m.tx.insert(t.comments).values({
      id: options.id, workspaceId: ctx.workspaceId, cardId, body, mentions, authorId: options.ai ? null : ctx.userId, isAi: !!options.ai,
    }).returning({ id: t.comments.id });
    const data = { commentId: comment.id, excerpt: excerpt(body) };
    if (mentions.length) await m.tx.insert(t.watchers).values(mentions.map((userId) => ({ workspaceId: ctx.workspaceId, cardId, userId }))).onConflictDoNothing();
    await m.activity(card, "comment.added", { ...data, mentions });
    return { ...comment, asksAssistant: !options.ai && body.includes("](panok)") };
  });
}

export const updateComment = (ctx: Ctx, cardId: string, id: string, body: string) => mutate(ctx, async (m) => {
  const card = await own(m, cardId);
  const mine = and(eq(t.comments.cardId, cardId), eq(t.comments.id, id), eq(t.comments.authorId, ctx.userId));
  const [comment] = await m.tx.select({ mentions: t.comments.mentions }).from(t.comments).where(mine);
  if (!comment) throw new AppError("forbidden");
  const mentions = await mentioned(m, body);
  await m.tx.update(t.comments).set({ body, mentions, editedAt: new Date() }).where(mine);
  const data = { commentId: id, excerpt: excerpt(body) };
  const open = await m.correct(cardId, id, (step) => (step.data.commentId === id ? { ...step, data: { ...data, mentions } } : step), "comment.added");
  // Someone named only now is told now; whoever was already named is not told twice.
  const added = mentions.filter((userId) => !comment.mentions.includes(userId));
  if (added.length) {
    await m.tx.insert(t.watchers).values(added.map((userId) => ({ workspaceId: ctx.workspaceId, cardId, userId }))).onConflictDoNothing();
    if (!open) {
      const told = await m.tx.select({ userId: t.notifications.userId }).from(t.notifications).where(and(eq(t.notifications.cardId, cardId), eq(t.notifications.type, "mentioned"), sql`${t.notifications.data}->>'commentId' = ${id}`));
      await m.notify(added.filter((userId) => !told.some((row) => row.userId === userId)), card, "mentioned", data, `mention:${id}`);
    }
  }
  m.touch("card", card.boardId, cardId);
});

export const deleteComment = (ctx: Ctx, cardId: string, id: string) => mutate(ctx, async (m) => {
  const card = await own(m, cardId);
  const [comment] = await m.tx.select().from(t.comments).where(and(eq(t.comments.cardId, cardId), eq(t.comments.id, id)));
  if (found(comment).authorId !== ctx.userId && ctx.role === "member") throw new AppError("forbidden");
  await eraseComment(m, card.id, id);
});

export async function eraseComment(m: Mutation, cardId: string, id: string) {
  const card = await own(m, cardId);
  found((await m.tx.delete(t.comments).where(and(eq(t.comments.cardId, cardId), eq(t.comments.id, id))).returning({ id: t.comments.id }))[0]);
  // The words must not live on in the history or in someone's notifications.
  await m.correct(cardId, id, (step) => (step.data.commentId === id ? null : step), "comment.removed");
  const about = and(eq(t.notifications.cardId, cardId), sql`${t.notifications.data}::text like ${`%${id}%`}`);
  await m.tx.delete(t.notifications).where(and(about, inArray(t.notifications.type, ["commented", "mentioned"])));
  // One that tells of more than the comment stays, without the words.
  for (const { id: noteId, data } of await m.tx.select({ id: t.notifications.id, data: t.notifications.data }).from(t.notifications).where(about)) {
    const { also, commentId, excerpt, ...rest } = data as Record<string, any>;
    const others = ((also ?? []) as Step[]).filter((step) => step.data.commentId !== id);
    await m.tx.update(t.notifications).set({ data: { ...rest, ...(commentId === id ? {} : { commentId, excerpt }), ...(others.length ? { also: others } : {}) } }).where(eq(t.notifications.id, noteId));
  }
  m.touch("card", card.boardId, cardId);
}

/** The two home screens. Both read the same cards; they differ in what they put first. */
export async function home(ctx: Ctx, timeZone: string) {
  const mine = { assigneeIds: [ctx.userId], status: "open" as const, timeZone };
  const followed = { watcherId: ctx.userId, status: "open" as const, timeZone };
  const [open, done, assigned, overdue, unassigned, stale, following, recent] = await Promise.all([
    listCards(ctx, { status: "open", timeZone, sort: "due", limit: 200 }),
    listCards(ctx, { status: "done", timeZone, sort: "completed", limit: 60 }),
    listCards(ctx, { ...mine, sort: "due", limit: 200 }),
    listCards(ctx, { ...followed, due: "overdue", sort: "due", limit: 20 }),
    listCards(ctx, { ...followed, assigneeIds: ["none"], sort: "created", limit: 20 }),
    listCards(ctx, { ...followed, staleDays: 3, sort: "activity", limit: 20 }),
    listCards(ctx, { ...followed, sort: "activity", limit: 60 }),
    listActivity(ctx, { limit: 30 }),
  ]);
  /** `open`: everybody's open jobs, the first 200 by date. `done`: everybody's finished ones, the last 60. */
  return { open: open.cards, openTotal: open.total, done: done.cards, doneTotal: done.total, assigned: assigned.cards, overdue: overdue.cards, unassigned: unassigned.cards, stale: stale.cards, following: following.cards, recent };
}
