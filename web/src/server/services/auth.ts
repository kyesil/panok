import { and, desc, eq, gt, inArray, isNull, lt, ne, or, sql } from "drizzle-orm";
import { deviceName, localeFor, type Locale } from "../../lib/describe";
import { hashPassword, hashToken, newToken, verifyPassword } from "../crypto";
import { db, t, type Orm, type Tx } from "../db";
import { env } from "../env";
import { AppError, found } from "../errors";
import { sendMail } from "../mail";
import type { Actor } from "./access";
import { record } from "./events";
import { discard, keysUnder } from "./files";
import { createWorkspace, defaultWorkspaceName } from "./workspaces";

const DAY = 86_400_000;
const WEB_DAYS = 30;
/** Counted from the last use. A phone keeps to what its owner chose; null never ends. */
const endOf = (client: "web" | "mobile", mobileDays: number | null) => {
  const days = client === "web" ? WEB_DAYS : mobileDays;
  return days === null ? null : new Date(Date.now() + days * DAY);
};
const alive = () => or(isNull(t.sessions.expiresAt), gt(t.sessions.expiresAt, new Date()));
export const API_KEY_PREFIX = "pnk_";

export const normalizeEmail = (email: string) => email.trim().toLowerCase();

export async function limit(key: string, max: number, windowSeconds: number) {
  const { rows } = await db.execute<{ count: number }>(sql`
    insert into rate_limits (key, count, reset_at) values (${key}, 1, now() + make_interval(secs => ${windowSeconds}))
    on conflict (key) do update set
      count = case when rate_limits.reset_at < now() then 1 else rate_limits.count + 1 end,
      reset_at = case when rate_limits.reset_at < now() then excluded.reset_at else rate_limits.reset_at end
    returning count`);
  if (rows[0].count > max) throw new AppError("rate_limited");
}

export async function createSession(userId: string, client: "web" | "mobile", userAgent?: string | null) {
  const token = newToken();
  const [user] = await db.select({ days: t.users.mobileSessionDays }).from(t.users).where(eq(t.users.id, userId));
  const expiresAt = endOf(client, found(user).days);
  await db.insert(t.sessions).values({ userId, client, tokenHash: hashToken(token), userAgent: userAgent?.slice(0, 300), expiresAt });
  return { token, expiresAt };
}

// Verified against when the address is unknown, so both answers take the same time.
let decoy: Promise<string> | undefined;

export async function login(email: string, password: string, ip: string) {
  const address = normalizeEmail(email);
  await limit(`login:ip:${ip}`, 30, 900);
  await limit(`login:email:${address}`, 10, 900);
  const [user] = await db.select().from(t.users).where(eq(t.users.email, address));
  const ok = await verifyPassword(password, user?.passwordHash ?? (await (decoy ??= hashPassword(newToken()))));
  if (!user || !ok) throw new AppError("bad_credentials");
  await db.delete(t.rateLimits).where(eq(t.rateLimits.key, `login:email:${address}`));
  // Said only to someone who knows the password.
  if (user.disabledAt) throw new AppError("account_disabled");
  return user;
}

export type Session = { actor: Actor; sessionId?: string; client: "web" | "mobile" | "api" };

export async function authenticate(token: string, userAgent?: string | null): Promise<Session | null> {
  if (token.startsWith(API_KEY_PREFIX)) {
    const [row] = await db.select({ key: t.apiKeys, name: t.users.name }).from(t.apiKeys)
      .innerJoin(t.users, eq(t.users.id, t.apiKeys.userId)).where(and(eq(t.apiKeys.tokenHash, hashToken(token)), isNull(t.users.disabledAt)));
    if (!row || (row.key.expiresAt && row.key.expiresAt < new Date())) return null;
    if (!row.key.lastUsedAt || row.key.lastUsedAt.getTime() < Date.now() - 60_000) {
      await db.update(t.apiKeys).set({ lastUsedAt: new Date() }).where(eq(t.apiKeys.id, row.key.id));
    }
    const { workspaceId, scope, contacts } = row.key;
    return { actor: { userId: row.key.userId, name: row.name, via: "api", key: { workspaceId, scope, contacts } }, client: "api" };
  }
  const [row] = await db.select({ session: t.sessions, name: t.users.name, days: t.users.mobileSessionDays }).from(t.sessions)
    .innerJoin(t.users, eq(t.users.id, t.sessions.userId))
    .where(and(eq(t.sessions.tokenHash, hashToken(token)), alive(), isNull(t.users.disabledAt)));
  if (!row) return null;
  const { session } = row;
  // Sliding expiry, written at most once an hour.
  if (session.lastUsedAt.getTime() < Date.now() - 3_600_000) {
    // An updated browser or app says its new name, so the list of devices stays true.
    await db.update(t.sessions).set({ lastUsedAt: new Date(), expiresAt: endOf(session.client, row.days), ...(deviceName(userAgent) ? { userAgent: userAgent!.slice(0, 300) } : {}) })
      .where(eq(t.sessions.id, session.id));
  }
  return { actor: { userId: session.userId, name: row.name, via: session.client }, sessionId: session.id, client: session.client };
}

export const logout = (sessionId: string) => db.delete(t.sessions).where(eq(t.sessions.id, sessionId));

/* ---- where someone is signed in --------------------------------------------- */
export async function listSessions(userId: string, current?: string) {
  const rows = await db.select({ id: t.sessions.id, client: t.sessions.client, userAgent: t.sessions.userAgent, lastUsedAt: t.sessions.lastUsedAt, createdAt: t.sessions.createdAt, expiresAt: t.sessions.expiresAt })
    .from(t.sessions).where(and(eq(t.sessions.userId, userId), alive())).orderBy(desc(t.sessions.lastUsedAt));
  return rows.map(({ userAgent, ...row }) => ({ ...row, device: deviceName(userAgent), current: row.id === current }))
    .sort((a, b) => Number(b.current) - Number(a.current));
}

/** Signs out one other device, or all of them. What it gets as notifications ends with it. */
export async function endSessions(userId: string, current: string | undefined, id?: string) {
  const ended = await db.delete(t.sessions).where(and(eq(t.sessions.userId, userId), id ? eq(t.sessions.id, id) : current ? ne(t.sessions.id, current) : undefined)).returning({ id: t.sessions.id });
  if (id) found(ended[0]);
  if (ended.length) await record(db, "session.ended", { actorId: userId, subjectId: userId });
}

/** Holds for the phones already signed in too, counted from when each was last used. */
export const setMobileSessionDays = (userId: string, days: number | null) => db.transaction(async (tx) => {
  await tx.update(t.users).set({ mobileSessionDays: days }).where(eq(t.users.id, userId));
  await tx.update(t.sessions).set({ expiresAt: days === null ? null : sql`${t.sessions.lastUsedAt} + make_interval(days => ${days})` })
    .where(and(eq(t.sessions.userId, userId), eq(t.sessions.client, "mobile"), alive()));
});

export async function createUser(tx: Tx | Orm, input: { email: string; name: string; password: string; isAdmin?: boolean; locale?: Locale }) {
  const passwordHash = await hashPassword(input.password);
  const [user] = await tx.insert(t.users).values({
    email: normalizeEmail(input.email), name: input.name.trim(), passwordHash, isAdmin: input.isAdmin ?? false,
  }).onConflictDoNothing().returning();
  if (!user) throw new AppError("email_taken");
  // Everyone starts with a workspace of their own.
  const workspace = await createWorkspace(tx, user.id, defaultWorkspaceName(input.name, input.locale ?? "tr"), input.locale ?? "tr");
  await tx.update(t.users).set({ lastWorkspaceId: workspace.id }).where(eq(t.users.id, user.id));
  return { ...user, lastWorkspaceId: workspace.id as string | null };
}

export async function signup(input: { email: string; name: string; password: string; locale?: Locale }, ip: string) {
  if (!env.allowSignup) throw new AppError("signup_closed");
  await limit(`signup:${ip}`, 5, 3600);
  return db.transaction(async (tx) => {
    const user = await createUser(tx, input);
    await record(tx, "account.created", { actorId: user.id, subjectId: user.id });
    return user;
  });
}

export async function requestReset(email: string, ip: string) {
  await limit(`reset:ip:${ip}`, 10, 3600);
  const [user] = await db.select().from(t.users).where(eq(t.users.email, normalizeEmail(email)));
  // The caller answers the same way whether or not the address exists.
  if (!user || user.disabledAt) return;
  await limit(`reset:user:${user.id}`, 3, 3600);
  const token = newToken();
  await db.delete(t.passwordResets).where(lt(t.passwordResets.expiresAt, new Date()));
  await db.insert(t.passwordResets).values({ tokenHash: hashToken(token), userId: user.id, expiresAt: new Date(Date.now() + 3_600_000) });
  const locale = localeFor(user.prefs);
  const tr = locale === "tr";
  await sendMail({
    to: user.email, locale, subject: tr ? "Panok şifrenizi yenileyin" : "Reset your Panok password",
    heading: tr ? "Şifrenizi yenileyin" : "Reset your password",
    lines: [tr ? "Bağlantı bir saat geçerli. Bu isteği siz yapmadıysanız bu iletiyi yok sayın." : "The link works for one hour. If you did not ask for this, ignore this message."],
    action: { label: tr ? "Yeni şifre belirle" : "Choose a new password", url: `${env.appUrl}/reset/${token}` },
  });
}

export async function resetPassword(token: string, password: string) {
  const passwordHash = await hashPassword(password);
  await db.transaction(async (tx) => {
    const [row] = await tx.delete(t.passwordResets).where(eq(t.passwordResets.tokenHash, hashToken(token))).returning();
    if (!row || row.expiresAt < new Date()) throw new AppError("token_invalid");
    await tx.update(t.users).set({ passwordHash }).where(eq(t.users.id, row.userId));
    await tx.delete(t.passwordResets).where(eq(t.passwordResets.userId, row.userId));
    await tx.delete(t.sessions).where(eq(t.sessions.userId, row.userId));
    await record(tx, "password.reset", { actorId: row.userId, subjectId: row.userId });
  });
}

export async function changePassword(userId: string, sessionId: string, current: string, next: string) {
  await limit(`password:${userId}`, 10, 900);
  const [user] = await db.select().from(t.users).where(eq(t.users.id, userId));
  if (!user || !(await verifyPassword(current, user.passwordHash))) throw new AppError("bad_credentials");
  await db.update(t.users).set({ passwordHash: await hashPassword(next) }).where(eq(t.users.id, userId));
  await db.delete(t.sessions).where(and(eq(t.sessions.userId, userId), ne(t.sessions.id, sessionId)));
  await record(db, "password.changed", { actorId: userId, subjectId: userId });
}

/**
 * For good. Workspaces nobody else is in go with their files; what was written in shared ones stays there without a name.
 * A shared workspace is never left without an owner: that has to be handed over first.
 */
export async function deleteAccount(userId: string, password: string) {
  await limit(`password:${userId}`, 10, 900);
  const [user] = await db.select().from(t.users).where(eq(t.users.id, userId));
  if (!user || !(await verifyPassword(password, user.passwordHash))) throw new AppError("bad_credentials");
  await db.transaction(async (tx) => {
    await eraseAccount(tx, userId);
    await record(tx, "account.deleted", {});
  });
}

export async function eraseAccount(tx: Tx, userId: string) {
  // Locked, so nobody joins or leaves in between.
  const { rows } = await tx.execute<{ id: string; others: number; owners: number }>(sql`
    select w.id, (select count(*)::int from workspace_members m where m.workspace_id = w.id and m.user_id <> ${userId}) others,
      (select count(*)::int from workspace_members m where m.workspace_id = w.id and m.user_id <> ${userId} and m.role = 'owner') owners
    from workspaces w where exists (select 1 from workspace_members m where m.workspace_id = w.id and m.user_id = ${userId}) for update of w`);
  if (rows.some((row) => row.others && !row.owners)) throw new AppError("last_owner");
  const alone = rows.filter((row) => !row.others).map((row) => row.id), shared = rows.filter((row) => row.others).map((row) => row.id);
  if (alone.length) {
    await discard(tx, await keysUnder(tx, inArray(t.attachments.workspaceId, alone)));
    await tx.delete(t.workspaces).where(inArray(t.workspaces.id, alone));
  }
  await tx.delete(t.users).where(eq(t.users.id, userId));
  for (const workspaceId of shared) {
    const [{ seq }] = await tx.update(t.workspaces).set({ changeSeq: sql`${t.workspaces.changeSeq} + 1` }).where(eq(t.workspaces.id, workspaceId)).returning({ seq: t.workspaces.changeSeq });
    await tx.insert(t.changes).values({ workspaceId, seq, scope: "workspace" });
  }
}
