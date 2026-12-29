import { and, asc, eq, sql } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import { localeFor, type Locale } from "../../lib/describe";
import { hashToken, newToken } from "../crypto";
import { db, t, type Orm, type Tx } from "../db";
import type { ColumnKind, Role } from "../db/schema";
import { env } from "../env";
import { AppError, found } from "../errors";
import { fault } from "../faults";
import { sendMail } from "../mail";
import { enter, requireRole, type Actor, type Ctx } from "./access";
import { createUser, limit, normalizeEmail } from "./auth";
import { record } from "./events";
import { discard, keysUnder } from "./files";
import { cancelDeliveries, mutate } from "./mutation";
import { initialPositions } from "./position";

export const DEFAULT_COLUMNS: Record<Locale, [string, ColumnKind][]> = {
  tr: [["Plan", "normal"], ["Bekliyor", "normal"], ["Yapılıyor", "normal"], ["Bitti", "done"], ["İptal", "cancelled"]],
  en: [["Plan", "normal"], ["Waiting", "normal"], ["In progress", "normal"], ["Done", "done"], ["Cancelled", "cancelled"]],
};

export async function insertBoard(tx: Tx | Orm, input: { id?: string; columnIds?: string[]; workspaceId: string; name: string; color: string; position: string; createdBy: string; locale: Locale }) {
  const { locale, columnIds, ...values } = input;
  const [board] = await tx.insert(t.boards).values(values).returning();
  const defaults = DEFAULT_COLUMNS[locale];
  const positions = initialPositions(defaults.length);
  await tx.insert(t.columns).values(defaults.map(([name, kind], index) => ({
    id: columnIds?.[index], workspaceId: input.workspaceId, boardId: board.id, name, kind, position: positions[index],
  })));
  return board;
}

export async function createWorkspace(tx: Tx | Orm, userId: string, name: string, locale: Locale) {
  const [workspace] = await tx.insert(t.workspaces).values({ name, createdBy: userId }).returning();
  await tx.insert(t.members).values({ workspaceId: workspace.id, userId, role: "owner" });
  await insertBoard(tx, {
    workspaceId: workspace.id, name: locale === "tr" ? "İşler" : "Work", color: "sage",
    position: initialPositions(1)[0], createdBy: userId, locale,
  });
  return workspace;
}

export const listWorkspaces = (userId: string) => db.select({
  id: t.workspaces.id, name: t.workspaces.name, role: t.members.role,
  memberCount: sql<number>`(select count(*)::int from workspace_members m where m.workspace_id = ${t.workspaces.id})`,
}).from(t.members).innerJoin(t.workspaces, eq(t.workspaces.id, t.members.workspaceId))
  .where(eq(t.members.userId, userId)).orderBy(asc(t.workspaces.createdAt));

/** Named after its owner, because everyone has one and people see several side by side: "Ayşe'nin alanı", "Mert'in alanı". */
export function defaultWorkspaceName(name: string, locale: Locale) {
  const first = name.trim().split(/\s+/)[0];
  if (locale === "en") return `${first}'s workspace`;
  const lower = first.toLocaleLowerCase("tr"), vowel = lower.match(/[aeıioöuü](?=[^aeıioöuü]*$)/)?.[0] ?? "e";
  const ending = { a: "ı", ı: "ı", e: "i", i: "i", o: "u", u: "u", ö: "ü", ü: "ü" }[vowel];
  return `${first}'${/[aeıioöuü]$/.test(lower) ? "n" : ""}${ending}n alanı`;
}

/** Turkish order: Ç after C, İ after I. The database's own order would put them after Z. */
export const byName = (column: AnyPgColumn) => sql`${column} collate "tr-x-icu"`;

/** Everything the interface needs to draw names, colours and columns. Read in one snapshot with its revision. */
export const bootstrap = (ctx: Ctx) => db.transaction(async (tx) => {
  const ws = ctx.workspaceId;
  const [workspace] = await tx.select().from(t.workspaces).where(eq(t.workspaces.id, ws));
  const boards = await tx.select().from(t.boards).where(eq(t.boards.workspaceId, ws)).orderBy(asc(t.boards.position));
  const columns = await tx.select().from(t.columns).where(eq(t.columns.workspaceId, ws)).orderBy(asc(t.columns.position));
  const labels = await tx.select().from(t.labels).where(eq(t.labels.workspaceId, ws)).orderBy(asc(t.labels.createdAt));
  const members = await tx.select({ id: t.users.id, name: t.users.name, email: t.users.email, role: t.members.role })
    .from(t.members).innerJoin(t.users, eq(t.users.id, t.members.userId)).where(eq(t.members.workspaceId, ws)).orderBy(byName(t.users.name));
  const seeContacts = !ctx.key || ctx.key.contacts;
  const organizations = await tx.select().from(t.organizations).where(eq(t.organizations.workspaceId, ws)).orderBy(byName(t.organizations.name));
  const contacts = seeContacts ? await tx.select().from(t.contacts).where(eq(t.contacts.workspaceId, ws)).orderBy(byName(t.contacts.name)) : [];
  const [own] = await tx.select({ provider: t.aiSettings.provider, model: t.aiSettings.model }).from(t.aiSettings).where(eq(t.aiSettings.workspaceId, ws));
  const [shared] = own ? [] : await tx.select({ provider: t.serverAiKeys.provider, model: t.serverAiKeys.model }).from(t.serverAi).innerJoin(t.serverAiKeys, eq(t.serverAiKeys.provider, t.serverAi.provider));
  const pick = (board: typeof boards[number]) => ({
    id: board.id, name: board.name, color: board.color, archivedAt: board.archivedAt,
    columns: columns.filter((column) => column.boardId === board.id).map(({ id, name, kind }) => ({ id, name, kind })),
  });
  return {
    id: ws, name: found(workspace).name, role: ctx.role, seq: workspace.changeSeq,
    boards: boards.filter((board) => !board.archivedAt).map(pick),
    archivedBoards: boards.filter((board) => board.archivedAt).map(pick),
    labels: labels.map(({ id, name, color }) => ({ id, name, color })),
    members,
    organizations: organizations.map(({ workspaceId: _, createdAt: __, ...organization }) =>
      seeContacts ? organization : { ...organization, phone: null, email: null, notes: null }),
    contacts: contacts.map(({ workspaceId: _, ...contact }) => contact),
    /** `shared`: the key is the server's, not this workspace's. */
    ai: own ? { ...own, shared: false } : shared ? { ...shared, shared: true } : null,
  };
}, { isolationLevel: "repeatable read", accessMode: "read only" });

/** What changed after a revision. `resync` asks the client to refetch everything. */
export async function changesSince(ctx: Ctx, since: number) {
  const [workspace] = await db.select({ seq: t.workspaces.changeSeq }).from(t.workspaces).where(eq(t.workspaces.id, ctx.workspaceId));
  const seq = found(workspace).seq;
  if (seq === since) return { seq, resync: false, workspace: false, boardIds: [], cardIds: [] };
  const { rows } = await db.execute<{ seq: string; scope: string; board_id: string | null; card_id: string | null }>(sql`
    select seq, scope, board_id, card_id from changes
    where workspace_id = ${ctx.workspaceId} and seq > ${since} and seq <= ${seq} order by seq limit 500`);
  const oldest = rows.length ? Number(rows[0].seq) : seq + 1;
  const resync = since > seq || rows.length === 500 || oldest > since + 1;
  const unique = (values: (string | null)[]) => [...new Set(values.filter((value): value is string => !!value))];
  return {
    seq, resync, workspace: rows.some((row) => row.scope !== "card"),
    boardIds: unique(rows.map((row) => row.board_id)), cardIds: unique(rows.map((row) => row.card_id)),
  };
}

export async function renameWorkspace(ctx: Ctx, name: string) {
  requireRole(ctx, "admin");
  await mutate(ctx, async (m) => {
    await m.tx.update(t.workspaces).set({ name }).where(eq(t.workspaces.id, ctx.workspaceId));
    m.touch("workspace");
  });
}

export async function deleteWorkspace(ctx: Ctx) {
  requireRole(ctx, "owner");
  const others = (await listWorkspaces(ctx.userId)).filter((workspace) => workspace.id !== ctx.workspaceId);
  // Nobody is left without a workspace.
  if (!others.length) throw new AppError("last_owner");
  await mutate(ctx, async (m) => {
    await discard(m.tx, await keysUnder(m.tx, eq(t.attachments.workspaceId, ctx.workspaceId)));
    await m.tx.delete(t.workspaces).where(eq(t.workspaces.id, ctx.workspaceId));
  });
}

async function assertOwnerRemains(tx: Tx, workspaceId: string, exceptUserId: string) {
  const owners = await tx.select().from(t.members).where(and(eq(t.members.workspaceId, workspaceId), eq(t.members.role, "owner")));
  if (!owners.some((owner) => owner.userId !== exceptUserId)) throw new AppError("last_owner");
}

export async function setMemberRole(ctx: Ctx, userId: string, role: Role) {
  requireRole(ctx, "owner");
  await mutate(ctx, async (m) => {
    if (role !== "owner") await assertOwnerRemains(m.tx, ctx.workspaceId, userId);
    const updated = await m.tx.update(t.members).set({ role })
      .where(and(eq(t.members.workspaceId, ctx.workspaceId), eq(t.members.userId, userId))).returning();
    found(updated[0]);
    m.touch("workspace");
  });
}

/** Admins remove members; anyone may leave. Assignments, follows and API keys go with the membership. */
export async function removeMember(ctx: Ctx, userId: string) {
  await mutate(ctx, async (m) => {
    const mine = and(eq(t.members.workspaceId, ctx.workspaceId), eq(t.members.userId, userId));
    const [target] = await m.tx.select().from(t.members).where(mine);
    if (userId !== ctx.userId) requireRole(ctx, found(target).role === "member" ? "admin" : "owner");
    if (found(target).role === "owner") await assertOwnerRemains(m.tx, ctx.workspaceId, userId);
    await m.tx.update(t.subtasks).set({ assigneeId: null })
      .where(and(eq(t.subtasks.workspaceId, ctx.workspaceId), eq(t.subtasks.assigneeId, userId)));
    await m.tx.delete(t.members).where(mine);
    await cancelDeliveries(m.tx, and(eq(t.notifications.workspaceId, ctx.workspaceId), eq(t.notifications.userId, userId)));
    m.touch("workspace");
    for (const board of await m.tx.select({ id: t.boards.id }).from(t.boards).where(eq(t.boards.workspaceId, ctx.workspaceId))) m.touch("board", board.id);
  });
}

export async function listInvites(ctx: Ctx) {
  requireRole(ctx, "admin");
  return db.select({ id: t.invites.id, email: t.invites.email, role: t.invites.role, expiresAt: t.invites.expiresAt })
    .from(t.invites).where(eq(t.invites.workspaceId, ctx.workspaceId)).orderBy(asc(t.invites.createdAt));
}

export async function invite(ctx: Ctx, email: string, role: Role) {
  requireRole(ctx, role === "member" ? "admin" : "owner");
  await limit(`invite:${ctx.userId}`, 30, 3600);
  const address = normalizeEmail(email);
  const [existing] = await db.select({ id: t.users.id, prefs: t.users.prefs }).from(t.users)
    .innerJoin(t.members, and(eq(t.members.userId, t.users.id), eq(t.members.workspaceId, ctx.workspaceId))).where(eq(t.users.email, address));
  if (existing) throw new AppError("email_taken");
  const token = newToken();
  const values = { role, tokenHash: hashToken(token), invitedBy: ctx.userId, expiresAt: new Date(Date.now() + 7 * 86_400_000) };
  await mutate(ctx, (m) => m.tx.insert(t.invites).values({ workspaceId: ctx.workspaceId, email: address, ...values })
    .onConflictDoUpdate({ target: [t.invites.workspaceId, t.invites.email], set: values }));
  const [workspace] = await db.select().from(t.workspaces).where(eq(t.workspaces.id, ctx.workspaceId));
  const [inviter] = await db.select().from(t.users).where(eq(t.users.id, ctx.userId));
  const locale = localeFor(inviter.prefs);
  const tr = locale === "tr";
  const url = `${env.appUrl}/invite/${token}`;
  let mailed = !!env.resendKey;
  await sendMail({
    to: address, locale,
    subject: tr ? `${ctx.name} sizi Panok'a davet etti` : `${ctx.name} invited you to Panok`,
    heading: tr ? `“${workspace.name}” ekibine katılın` : `Join “${workspace.name}”`,
    lines: [tr ? `${ctx.name} sizi Panok'ta birlikte çalışmaya davet etti. Bağlantı 7 gün geçerli.` : `${ctx.name} invited you to work together in Panok. The link works for 7 days.`],
    action: { label: tr ? "Daveti kabul et" : "Accept the invitation", url },
  }).catch((error) => { mailed = false; fault("invite", error); });
  // The link is returned as well, so an invitation still works by WhatsApp or while mail is not set up.
  return { url, mailed };
}

export async function revokeInvite(ctx: Ctx, id: string) {
  requireRole(ctx, "admin");
  await db.delete(t.invites).where(and(eq(t.invites.workspaceId, ctx.workspaceId), eq(t.invites.id, id)));
}

async function validInvite(tx: Tx | Orm, token: string) {
  const [row] = await tx.select({ invite: t.invites, workspace: t.workspaces.name, inviter: t.users.name }).from(t.invites)
    .innerJoin(t.workspaces, eq(t.workspaces.id, t.invites.workspaceId))
    .leftJoin(t.users, eq(t.users.id, t.invites.invitedBy)).where(eq(t.invites.tokenHash, hashToken(token)));
  if (!row || row.invite.expiresAt < new Date()) throw new AppError("invite_invalid");
  return row;
}

export async function readInvite(token: string) {
  const { invite, workspace, inviter } = await validInvite(db, token);
  const [account] = await db.select({ id: t.users.id }).from(t.users).where(eq(t.users.email, invite.email));
  return { email: invite.email, workspace, inviter, hasAccount: !!account };
}

/** Makes someone a member and opens the workspace for them the next time. */
export async function joinWorkspace(tx: Tx, workspaceId: string, userId: string, role: Role) {
  await tx.insert(t.members).values({ workspaceId, userId, role }).onConflictDoNothing();
  await tx.update(t.users).set({ lastWorkspaceId: workspaceId }).where(eq(t.users.id, userId));
  const [workspace] = await tx.update(t.workspaces).set({ changeSeq: sql`${t.workspaces.changeSeq} + 1` }).where(eq(t.workspaces.id, workspaceId)).returning({ seq: t.workspaces.changeSeq });
  await tx.insert(t.changes).values({ workspaceId, seq: found(workspace).seq, scope: "workspace" });
}

/** A new person sets a name and password; an existing one must be signed in as the invited address. */
export async function acceptInvite(token: string, actor: Actor | null, account?: { name: string; password: string; locale?: Locale }) {
  const { invite } = await validInvite(db, token);
  return db.transaction(async (tx) => {
    // Deleting first makes the link single use even when it is opened twice at once.
    const [claimed] = await tx.delete(t.invites).where(eq(t.invites.id, invite.id)).returning();
    if (!claimed) throw new AppError("invite_invalid");
    let [user] = await tx.select().from(t.users).where(eq(t.users.email, invite.email));
    if (user) {
      if (actor?.userId !== user.id) throw new AppError("unauthorized");
    } else {
      if (!account) throw new AppError("invalid");
      user = await createUser(tx, { email: invite.email, ...account });
    }
    await joinWorkspace(tx, invite.workspaceId, user.id, invite.role);
    await record(tx, account && actor?.userId !== user.id ? "account.created" : "account.joined", { actorId: user.id, subjectId: user.id, workspaceId: invite.workspaceId });
    return { user, workspaceId: invite.workspaceId };
  });
}

export async function createOwnWorkspace(actor: Actor, name: string, locale: Locale) {
  const workspace = await db.transaction((tx) => createWorkspace(tx, actor.userId, name, locale));
  return enter(actor, workspace.id);
}
