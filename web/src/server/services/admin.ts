import { and, desc, eq, isNull, lt, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { Locale } from "../../lib/describe";
import { hashPassword } from "../crypto";
import { db, t, type Tx } from "../db";
import type { Role } from "../db/schema";
import { AppError, found } from "../errors";
import { enter, requireRole, type Actor } from "./access";
import { createUser, eraseAccount, normalizeEmail } from "./auth";
import { eraseComment } from "./cards";
import { record } from "./events";
import { eraseFile } from "./files";
import { cancelDeliveries, mutate } from "./mutation";
import { byName, joinWorkspace } from "./workspaces";

/** Runs the whole server, not one workspace. Asked of the database every time, so taking the right away works at once. */
export async function requireAdmin(actor: Actor) {
  if (actor.key) throw new AppError("forbidden");
  const [user] = await db.select({ id: t.users.id }).from(t.users).where(and(eq(t.users.id, actor.userId), eq(t.users.isAdmin, true), isNull(t.users.disabledAt)));
  if (!user) throw new AppError("forbidden");
}

export const openReports = async () => (await db.select({ count: sql<number>`count(*)::int` }).from(t.reports).where(isNull(t.reports.resolvedAt)))[0]!.count;

/* ---- people --------------------------------------------------------------- */
export const listPeople = () => db.select({
  id: t.users.id, name: t.users.name, email: t.users.email, isAdmin: t.users.isAdmin, disabledAt: t.users.disabledAt, createdAt: t.users.createdAt,
  lastSeenAt: sql<string | null>`(select to_json(max(s.last_used_at)) from sessions s where s.user_id = users.id)`,
  workspaces: sql<{ name: string; role: Role }[]>`(select coalesce(jsonb_agg(jsonb_build_object('name', w.name, 'role', m.role) order by w.created_at), '[]') from workspace_members m join workspaces w on w.id = m.workspace_id where m.user_id = users.id)`,
}).from(t.users).orderBy(byName(t.users.name));

export type NewPerson = { name: string; email: string; password: string; isAdmin: boolean; locale: Locale; workspaceId?: string | null; role: Role };

/** The password is only kept as a digest; whoever set it still has it on the screen. */
export async function addPerson(actor: Actor, input: NewPerson) {
  // Into a workspace of their own choosing only where the administrator could invite as well.
  if (input.workspaceId) requireRole(await enter(actor, input.workspaceId), input.role === "member" ? "admin" : "owner");
  return db.transaction(async (tx) => {
    const user = await createUser(tx, input);
    if (input.workspaceId) await joinWorkspace(tx, input.workspaceId, user.id, input.role);
    await record(tx, "account.created", { actorId: actor.userId, subjectId: user.id, workspaceId: input.workspaceId });
    if (input.isAdmin) await record(tx, "admin.given", { actorId: actor.userId, subjectId: user.id });
    return { id: user.id, name: user.name, email: user.email };
  });
}

/**
 * Administrators change others, never themselves: so whoever does it is still there afterwards, and one always remains.
 * Their rows are locked first, or two of them could shut each other out at the same moment.
 */
const change = <T>(actor: Actor, id: string, work: (tx: Tx, target: typeof t.users.$inferSelect) => Promise<T>) => {
  if (id === actor.userId) throw new AppError("forbidden", "Not on your own account");
  return db.transaction(async (tx) => {
    const admins = await tx.select().from(t.users).where(eq(t.users.isAdmin, true)).orderBy(t.users.id).for("update");
    if (!admins.some((admin) => admin.id === actor.userId && !admin.disabledAt)) throw new AppError("forbidden");
    return work(tx, found((await tx.select().from(t.users).where(eq(t.users.id, id)))[0]));
  });
};

/** Signs the person out everywhere: whoever knew the old password is out as well. */
export async function setPassword(actor: Actor, id: string, password: string) {
  const passwordHash = await hashPassword(password);
  return change(actor, id, async (tx, target) => {
    await tx.update(t.users).set({ passwordHash }).where(eq(t.users.id, id));
    await tx.delete(t.passwordResets).where(eq(t.passwordResets.userId, id));
    await tx.delete(t.sessions).where(eq(t.sessions.userId, id));
    await tx.delete(t.rateLimits).where(eq(t.rateLimits.key, `login:email:${target.email}`));
    await record(tx, "password.set", { actorId: actor.userId, subjectId: id });
    return { name: target.name, email: target.email };
  });
}

/** For whoever runs the server: hands the administrator's account, with all that is in it, a new address and password. Says whether there was one. */
export async function renameAdmin(before: string, next: { email: string; name: string; password: string }) {
  const passwordHash = await hashPassword(next.password);
  return db.transaction(async (tx) => {
    const [user] = await tx.update(t.users).set({ email: normalizeEmail(next.email), name: next.name, passwordHash })
      .where(and(eq(t.users.email, normalizeEmail(before)), eq(t.users.isAdmin, true))).returning({ id: t.users.id });
    if (!user) return false;
    await tx.delete(t.passwordResets).where(eq(t.passwordResets.userId, user.id));
    await tx.delete(t.sessions).where(eq(t.sessions.userId, user.id));
    await record(tx, "account.updated", { subjectId: user.id });
    await record(tx, "password.set", { subjectId: user.id });
    return true;
  });
}

export const updatePerson = (actor: Actor, id: string, patch: { name?: string; email?: string; isAdmin?: boolean; disabled?: boolean }) => change(actor, id, async (tx, target) => {
  const note = (type: Parameters<typeof record>[1]) => record(tx, type, { actorId: actor.userId, subjectId: id });
  const email = patch.email === undefined ? target.email : normalizeEmail(patch.email), name = patch.name ?? target.name;
  if (email !== target.email || name !== target.name) {
    if (email !== target.email && (await tx.select({ id: t.users.id }).from(t.users).where(eq(t.users.email, email))).length) throw new AppError("email_taken");
    await tx.update(t.users).set({ email, name }).where(eq(t.users.id, id));
    // A link sent to the old address must not open the account any more.
    if (email !== target.email) await tx.delete(t.passwordResets).where(eq(t.passwordResets.userId, id));
    await note("account.updated");
  }
  if (patch.isAdmin !== undefined && patch.isAdmin !== target.isAdmin) {
    await tx.update(t.users).set({ isAdmin: patch.isAdmin }).where(eq(t.users.id, id));
    await note(patch.isAdmin ? "admin.given" : "admin.taken");
  }
  if (patch.disabled !== undefined && patch.disabled !== !!target.disabledAt) {
    await tx.update(t.users).set({ disabledAt: patch.disabled ? new Date() : null }).where(eq(t.users.id, id));
    if (patch.disabled) {
      await tx.delete(t.sessions).where(eq(t.sessions.userId, id));
      await cancelDeliveries(tx, eq(t.notifications.userId, id));
    }
    await note(patch.disabled ? "account.disabled" : "account.enabled");
  }
});

export const removePerson = (actor: Actor, id: string) => change(actor, id, async (tx) => {
  await eraseAccount(tx, id);
  await record(tx, "account.deleted", { actorId: actor.userId });
});

/* ---- reports -------------------------------------------------------------- */
const reporter = alias(t.users, "reporter"), subject = alias(t.users, "subject"), resolver = alias(t.users, "resolver");

export const listReports = (resolved: boolean, before?: Date) => db.select({
  id: t.reports.id, kind: t.reports.kind, reason: t.reports.reason, note: t.reports.note, excerpt: t.reports.excerpt, createdAt: t.reports.createdAt, resolvedAt: t.reports.resolvedAt,
  reporterId: t.reports.reporterId, reporter: reporter.name, subjectId: t.reports.subjectId, subject: subject.name, subjectDisabledAt: subject.disabledAt, resolver: resolver.name,
  workspaceId: t.reports.workspaceId, workspace: t.workspaces.name, cardId: t.reports.cardId,
  /** Whether what was reported is still there to be removed. */
  present: sql<boolean>`exists (select 1 from comments c where c.id = ${t.reports.targetId} and ${t.reports.kind} = 'comment') or exists (select 1 from attachments a where a.id = ${t.reports.targetId} and ${t.reports.kind} = 'file')`,
}).from(t.reports).leftJoin(reporter, eq(reporter.id, t.reports.reporterId)).leftJoin(subject, eq(subject.id, t.reports.subjectId)).leftJoin(resolver, eq(resolver.id, t.reports.resolvedBy))
  .leftJoin(t.workspaces, eq(t.workspaces.id, t.reports.workspaceId))
  .where(and(resolved ? sql`${t.reports.resolvedAt} is not null` : isNull(t.reports.resolvedAt), before ? lt(t.reports.createdAt, before) : undefined))
  .orderBy(desc(t.reports.createdAt)).limit(50);

export async function resolveReport(actor: Actor, id: string, resolved: boolean) {
  const [row] = await db.update(t.reports).set(resolved ? { resolvedAt: new Date(), resolvedBy: actor.userId } : { resolvedAt: null, resolvedBy: null }).where(eq(t.reports.id, id)).returning();
  found(row);
  if (resolved) await record(db, "report.resolved", { actorId: actor.userId, subjectId: row.subjectId, workspaceId: row.workspaceId });
}

/** Takes the reported comment or file away for everyone, and closes every request about it. */
export async function removeReported(actor: Actor, id: string) {
  const report = found((await db.select().from(t.reports).where(eq(t.reports.id, id)))[0]);
  const { kind, cardId, targetId, workspaceId } = report;
  if (!workspaceId || !targetId || !(kind === "file" || (kind === "comment" && cardId))) throw new AppError("invalid");
  await mutate({ workspaceId, userId: null, name: "Panok", via: "web" }, async (m) => {
    await (kind === "comment" ? eraseComment(m, cardId!, targetId) : eraseFile(m, cardId, targetId));
    await m.tx.update(t.reports).set({ resolvedAt: new Date(), resolvedBy: actor.userId }).where(and(eq(t.reports.targetId, targetId), isNull(t.reports.resolvedAt)));
    await record(m.tx, "report.removed", { actorId: actor.userId, subjectId: report.subjectId, workspaceId });
  });
}

/* ---- how it is going ------------------------------------------------------- */
export async function readStats(timeZone: string) {
  const one = async <T extends Record<string, unknown>>(query: ReturnType<typeof sql>) => (await db.execute<T>(query)).rows[0]!;
  const [totals, delivery, days, places] = await Promise.all([
    one<Record<"people" | "disabled" | "active" | "phones" | "workspaces" | "cards" | "openCards" | "comments" | "files" | "fileBytes" | "databaseBytes" | "faults", number>>(sql`select
      (select count(*)::int from users where disabled_at is null) people, (select count(*)::int from users where disabled_at is not null) disabled,
      (select count(*)::int from (select user_id from sessions where last_used_at > now() - interval '7 days' union select actor_id from activities where actor_id is not null and created_at > now() - interval '7 days') x) active,
      (select count(distinct user_id)::int from sessions where client = 'mobile') phones,
      (select count(*)::int from workspaces) workspaces, (select count(*)::int from cards) cards,
      (select count(*)::int from cards c join columns k on k.id = c.column_id where k.kind = 'normal' and c.archived_at is null) "openCards",
      (select count(*)::int from comments) comments, (select count(*)::int from attachments where status = 'ready') files,
      (select coalesce(sum(size), 0)::float8 from attachments where status = 'ready') "fileBytes", pg_database_size(current_database())::float8 "databaseBytes",
      (select count(*)::int from faults where last_at > now() - interval '7 days') faults`),
    one<Record<"emailSent" | "emailFailed" | "pushSent" | "pushFailed", number>>(sql`select
      count(*) filter (where email_state = 'sent')::int "emailSent", count(*) filter (where email_state = 'failed')::int "emailFailed",
      count(*) filter (where push_state = 'sent')::int "pushSent", count(*) filter (where push_state = 'failed')::int "pushFailed"
      from notifications where created_at > now() - interval '7 days'`),
    db.execute<{ day: string; events: number; people: number }>(sql`
      select to_char(d.day, 'YYYY-MM-DD') "day", count(a.id)::int events, count(distinct a.actor_id)::int people
      from generate_series(date_trunc('day', now() at time zone ${timeZone}) - interval '29 days', date_trunc('day', now() at time zone ${timeZone}), interval '1 day') d(day)
      left join activities a on a.created_at >= (d.day at time zone ${timeZone}) and a.created_at < ((d.day + interval '1 day') at time zone ${timeZone})
      group by d.day order by d.day`),
    db.execute<{ id: string; name: string; members: number; cards: number; lastAt: string | null }>(sql`
      select w.id, w.name, (select count(*)::int from workspace_members m where m.workspace_id = w.id) members, count(c.id)::int cards, to_json(max(c.last_activity_at)) "lastAt"
      from workspaces w left join cards c on c.workspace_id = w.id group by w.id order by max(c.last_activity_at) desc nulls last limit 100`),
  ]);
  return { totals, delivery, days: days.rows, workspaces: places.rows };
}

const PAGE = 50;
/** Work is listed without its words: who worked where is enough to run a server, what they wrote is for their team. */
export async function listEvents(kind: "account" | "work", before?: number) {
  if (kind === "work") return db.select({
    id: t.activities.id, type: t.activities.type, via: t.activities.via, createdAt: t.activities.createdAt, actorId: t.activities.actorId, actor: t.users.name, workspace: t.workspaces.name,
  }).from(t.activities).innerJoin(t.workspaces, eq(t.workspaces.id, t.activities.workspaceId)).leftJoin(t.users, eq(t.users.id, t.activities.actorId))
    .where(before ? lt(t.activities.id, before) : undefined).orderBy(desc(t.activities.id)).limit(PAGE);
  return db.select({
    id: t.events.id, type: t.events.type, createdAt: t.events.createdAt, actorId: t.events.actorId, actor: reporter.name, subjectId: t.events.subjectId, subject: subject.name, workspace: t.workspaces.name,
  }).from(t.events).leftJoin(reporter, eq(reporter.id, t.events.actorId)).leftJoin(subject, eq(subject.id, t.events.subjectId)).leftJoin(t.workspaces, eq(t.workspaces.id, t.events.workspaceId))
    .where(before ? lt(t.events.id, before) : undefined).orderBy(desc(t.events.id)).limit(PAGE);
}

export const listFaults = () => db.select().from(t.faults).orderBy(desc(t.faults.lastAt)).limit(200);
/** Taken off the list. If it happens again it comes back, counted from one. */
export const clearFaults = (id?: string) => db.delete(t.faults).where(id ? eq(t.faults.id, id) : undefined);
