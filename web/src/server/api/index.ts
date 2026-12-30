import { Hono, type Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { z } from "zod";
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { localeFor, localeOf } from "../../lib/describe";
import { PERIODS } from "../../lib/periods";
import { EVENT_KINDS, type EventKind } from "../../lib/steps";
import { answerInComment, ask, testConnection } from "../ai/assistant";
import * as chatgpt from "../ai/chatgpt";
import { handleMcp } from "../ai/mcp";
import * as providers from "../ai/providers";
import * as subscription from "../ai/subscription";
import { background } from "../background";
import { hashToken, newToken, safeEqual } from "../crypto";
import { db, t } from "../db";
import { env } from "../env";
import { AppError, found } from "../errors";
import { browserFault, fault } from "../faults";
import { enter, type Ctx } from "../services/access";
import * as admin from "../services/admin";
import * as auth from "../services/auth";
import * as boards from "../services/boards";
import * as cards from "../services/cards";
import * as directory from "../services/directory";
import { recordNow } from "../services/events";
import * as files from "../services/files";
import { readServer, saveServer } from "../services/server";
import * as summaries from "../services/summaries";
import * as talks from "../services/talks";
import { importPhoneBook } from "../services/import";
import { maybeRunReminders, runMaintenance, startScheduler } from "../services/reminders";
import * as safety from "../services/safety";
import * as workspaces from "../services/workspaces";

type Env = { Variables: { session: auth.Session; ctx: Ctx } };
type C = Context<Env>;
const COOKIE = "panok_session";

/* ---- input ------------------------------------------------------------- */
const name = z.string().trim().min(1).max(120);
const email = z.email().max(200);
const password = z.string().min(8).max(200);
const uuid = z.uuid();
const date = z.iso.datetime({ offset: true }).transform((value) => new Date(value));
const color = z.enum(["sage", "lagoon", "sky", "slate", "rose", "apricot", "sand", "olive"]);
const locale = z.enum(["tr", "en"]);
const optionalText = (max: number) => z.string().trim().max(max).nullish().transform((value) => (value === undefined ? undefined : value || null));
const kind = z.enum(["normal", "done", "cancelled"]);
/** A phone that was offline names what it made itself, so sending it twice makes one. */
const given = { id: uuid.optional() };

async function body<S extends z.ZodType>(c: C, schema: S): Promise<z.output<S>> {
  const parsed = schema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) throw new AppError("invalid", parsed.error.issues[0]?.message, parsed.error.issues.map(({ path, message }) => ({ path: path.join("."), message })));
  return parsed.data;
}
function param(c: C, key: string) {
  const value = uuid.safeParse(c.req.param(key));
  if (!value.success) throw new AppError("not_found");
  return value.data;
}
function query<S extends z.ZodType>(c: C, schema: S): z.output<S> {
  const parsed = schema.safeParse(c.req.query());
  if (!parsed.success) throw new AppError("invalid", parsed.error.issues[0]?.message);
  return parsed.data;
}

/* ---- request identity --------------------------------------------------- */
// Caddy and Vercel both write X-Forwarded-For themselves; X-Real-IP passes through Caddy as the visitor sent it.
const ip = (c: C) => (c.req.header("x-forwarded-for")?.split(",")[0] ?? "local").trim();
const language = (c: C) => localeOf(c.req.header("accept-language")?.slice(0, 2).toLowerCase(), "tr");
const secure = () => env.appUrl.startsWith("https:");

async function identify(c: C): Promise<auth.Session | null> {
  const bearer = c.req.header("authorization")?.match(/^Bearer (.+)$/i)?.[1];
  const agent = c.req.header("user-agent");
  if (bearer) return auth.authenticate(bearer.trim(), agent);
  const cookie = getCookie(c, COOKIE);
  if (!cookie) return null;
  // Cookies travel by themselves, so a write must prove it came from our own pages.
  if (!["GET", "HEAD"].includes(c.req.method)) {
    const origin = c.req.header("origin");
    if (origin ? origin !== new URL(env.appUrl).origin : c.req.header("sec-fetch-site") !== "same-origin") throw new AppError("forbidden", "Wrong origin");
  }
  return auth.authenticate(cookie, agent);
}

async function openSession(c: C, userId: string, client: "web" | "mobile") {
  const { token, expiresAt } = await auth.createSession(userId, client, c.req.header("user-agent"));
  if (client === "mobile") return { token };
  setCookie(c, COOKIE, token, { httpOnly: true, sameSite: "Lax", secure: secure(), path: "/", expires: expiresAt ?? undefined });
  return {};
}

startScheduler();
const api = new Hono<Env>().basePath("/api");

api.onError((error, c) => {
  if (error instanceof AppError) return c.json({ error: { code: error.code, message: error.message, details: error.details } }, error.status as 400);
  fault("api", error, `${c.req.method} ${c.req.path}`);
  return c.json({ error: { code: "server_error", message: "Something went wrong" } }, 500);
});
api.notFound((c) => c.json({ error: { code: "not_found", message: "No such endpoint" } }, 404));
api.use(async (c, next) => { await next(); if (!c.res.headers.has("cache-control")) c.res.headers.set("cache-control", "no-store"); });

/* ---- public --------------------------------------------------------------- */
api.get("/health", async (c) => { await db.execute(sql`select 1`); return c.json({ app: "panok", ok: true, signup: env.allowSignup }); });

const client = z.enum(["web", "mobile"]).default("web");
api.post("/auth/login", async (c) => {
  const input = await body(c, z.object({ email, password: z.string().min(1).max(200), client }));
  const user = await auth.login(input.email, input.password, ip(c));
  await recordNow(`signin.${input.client}`, { actorId: user.id, subjectId: user.id });
  return c.json({ ok: true, ...(await openSession(c, user.id, input.client)) });
});
api.post("/auth/signup", async (c) => {
  const input = await body(c, z.object({ email, name, password, client, locale: locale.optional() }));
  const user = await auth.signup({ ...input, locale: input.locale ?? language(c) }, ip(c));
  return c.json({ ok: true, ...(await openSession(c, user.id, input.client)) });
});
api.post("/auth/forgot", async (c) => {
  const input = await body(c, z.object({ email }));
  await auth.requestReset(input.email, ip(c));
  return c.json({ ok: true });
});
api.post("/auth/reset", async (c) => {
  const input = await body(c, z.object({ token: z.string().min(20), password }));
  await auth.resetPassword(input.token, input.password);
  return c.json({ ok: true });
});
api.get("/invites/:token", async (c) => c.json(await workspaces.readInvite(c.req.param("token"))));
api.post("/invites/:token", async (c) => {
  const input = await body(c, z.object({ account: z.object({ name, password, locale: locale.optional() }).optional(), client }));
  const session = await identify(c);
  if (session?.actor.key) throw new AppError("forbidden");
  const { user, workspaceId } = await workspaces.acceptInvite(c.req.param("token"), session?.actor ?? null, input.account);
  return c.json({ workspaceId, ...(session?.actor.userId === user.id ? {} : await openSession(c, user.id, input.client)) });
});

api.get("/cron/run", async (c) => {
  const given = c.req.header("authorization")?.replace(/^Bearer /i, "") ?? "";
  if (!env.cronSecret || !safeEqual(given, env.cronSecret)) throw new AppError("unauthorized");
  return c.json(await runMaintenance());
});

/* ---- signed in ------------------------------------------------------------ */
api.use(async (c, next) => {
  const session = await identify(c);
  if (!session) {
    if (c.req.path === "/api/mcp") c.header("www-authenticate", 'Bearer realm="panok"');
    throw new AppError("unauthorized");
  }
  c.set("session", session);
  await next();
});

async function preferences(userId: string) {
  const [user] = await db.select({ prefs: t.users.prefs }).from(t.users).where(eq(t.users.id, userId));
  const zone = user?.prefs.timeZone;
  return { locale: localeFor(user?.prefs), timeZone: typeof zone === "string" ? zone : "Europe/Istanbul" };
}

api.all("/mcp", async (c) => {
  const { actor } = c.get("session");
  return handleMcp(c.req.raw, actor, await preferences(actor.userId));
});

const me = new Hono<Env>();
// An API key acts inside its workspace; it cannot touch the person's account.
me.use(async (c, next) => { if (c.get("session").actor.key) throw new AppError("forbidden"); await next(); });
const uid = (c: C) => c.get("session").actor.userId;
const ok = async (c: C, work: Promise<unknown>) => { await work; return c.json({ ok: true }); };

me.get("/", async (c) => {
  const [user] = await db.select().from(t.users).where(eq(t.users.id, uid(c)));
  const list = await workspaces.listWorkspaces(uid(c));
  const { passwordHash: _, createdAt: __, disabledAt: ___, ...profile } = found(user);
  const lastWorkspaceId = list.some((item) => item.id === user.lastWorkspaceId) ? user.lastWorkspaceId : list[0]?.id ?? null;
  const [blocked, openReports, plan] = await Promise.all([safety.blockedBy(uid(c)), user.isAdmin ? admin.openReports() : 0, chatgpt.planOpen(uid(c))]);
  return c.json({ user: { ...profile, lastWorkspaceId }, workspaces: list, blocked, openReports, server: { url: env.appUrl, maxUploadBytes: env.maxUploadBytes, mail: !!env.resendKey, push: !!env.fcmServiceAccount, chatgpt: plan } });
});
me.patch("/", async (c) => {
  const input = await body(c, z.object({
    name: name.optional(), lastWorkspaceId: uuid.optional(),
    prefs: z.record(z.string().max(80), z.union([z.string().max(500), z.number(), z.boolean(), z.null(), z.array(z.string().max(80)).max(50)])).optional(),
  }));
  if (input.prefs?.timeZone) try { new Intl.DateTimeFormat("en", { timeZone: String(input.prefs.timeZone) }); } catch { throw new AppError("invalid", "Unknown time zone"); }
  if (input.lastWorkspaceId) await enter(c.get("session").actor, input.lastWorkspaceId);
  const { prefs, ...rest } = input;
  await db.update(t.users).set({
    ...rest,
    // Merged in the database, so two open tabs do not undo each other. Null removes a key.
    ...(prefs ? { prefs: sql`jsonb_strip_nulls(${t.users.prefs} || ${JSON.stringify(prefs)}::jsonb)` } : { name: rest.name ?? sql`${t.users.name}` }),
  }).where(eq(t.users.id, uid(c)));
  return c.json({ ok: true });
});
me.post("/password", async (c) => {
  const input = await body(c, z.object({ current: z.string().min(1).max(200), next: password }));
  await auth.changePassword(uid(c), found(c.get("session").sessionId), input.current, input.next);
  return c.json({ ok: true });
});
me.post("/logout", async (c) => {
  await auth.logout(found(c.get("session").sessionId));
  deleteCookie(c, COOKIE, { path: "/" });
  return c.json({ ok: true });
});
me.get("/sessions", async (c) => {
  const [items, [user]] = await Promise.all([auth.listSessions(uid(c), c.get("session").sessionId), db.select({ days: t.users.mobileSessionDays }).from(t.users).where(eq(t.users.id, uid(c)))]);
  return c.json({ items, mobileDays: found(user).days });
});
me.patch("/sessions", async (c) => ok(c, auth.setMobileSessionDays(uid(c), (await body(c, z.object({ mobileDays: z.number().int().min(1).max(3650).nullable() }))).mobileDays)));
/** Every other device. */
me.delete("/sessions", (c) => ok(c, auth.endSessions(uid(c), found(c.get("session").sessionId))));
me.delete("/sessions/:id", (c) => ok(c, auth.endSessions(uid(c), c.get("session").sessionId, param(c, "id"))));
me.post("/workspaces", async (c) => {
  const input = await body(c, z.object({ name, locale: locale.optional() }));
  const ctx = await workspaces.createOwnWorkspace(c.get("session").actor, input.name, input.locale ?? language(c));
  return c.json({ id: ctx.workspaceId }, 201);
});

const moment = date.nullish().transform((value) => value ?? null);
const phoneBook = z.object({
  id: uuid, name,
  boards: z.array(z.object({ id: uuid, name, color, archived: z.boolean().default(false), columns: z.array(z.object({ id: uuid, name, kind })).min(1).max(50) })).min(1).max(200),
  labels: z.array(z.object({ id: uuid, name: z.string().trim().min(1).max(60), color })).max(500),
  organizations: z.array(z.object({
    id: uuid, name, kind: z.enum(["municipality", "company", "other"]), phone: optionalText(40), email: optionalText(200), address: optionalText(500),
    lat: z.number().min(-90).max(90).nullish(), lng: z.number().min(-180).max(180).nullish(), notes: optionalText(5000),
  })).max(5000),
  contacts: z.array(z.object({ id: uuid, organizationId: uuid.nullish().transform((value) => value ?? null), name, title: optionalText(120), phone: optionalText(40), email: optionalText(200) })).max(10_000),
  cards: z.array(z.object({
    id: uuid, number: z.number().int().min(1).max(1_000_000), columnId: uuid, title: z.string().trim().min(1).max(300), description: z.string().max(50_000).default(""), startAt: moment, dueAt: moment, dueHasTime: z.boolean().default(false),
    remindMinutes: z.number().int().min(0).max(43_200).nullish().transform((value) => value ?? null), completedAt: moment, archivedAt: moment, createdAt: date, lastMovedAt: date,
    organizationId: uuid.nullish().transform((value) => value ?? null), contactId: uuid.nullish().transform((value) => value ?? null), labelIds: z.array(uuid).max(50), mine: z.boolean(), watching: z.boolean(),
    subtasks: z.array(z.object({ id: uuid, title: z.string().trim().min(1).max(300), doneAt: moment, mine: z.boolean().default(false) })).max(500),
    comments: z.array(z.object({ id: uuid, body: z.string().trim().min(1).max(10_000), createdAt: date, editedAt: moment })).max(2000),
    activity: z.array(z.object({ type: z.string().regex(/^(card|subtask|comment|file)\.[a-z]+$/).max(40), data: z.record(z.string().max(40), z.unknown()), createdAt: date })).max(500),
  })).max(20_000),
});
me.post("/import", async (c) => c.json(await importPhoneBook(c.get("session").actor, await body(c, phoneBook)), 201));

me.delete("/", async (c) => {
  await auth.deleteAccount(uid(c), (await body(c, z.object({ password: z.string().min(1).max(200) }))).password);
  deleteCookie(c, COOKIE, { path: "/" });
  return c.json({ ok: true });
});

me.put("/blocks/:id", (c) => ok(c, safety.block(c.get("session").actor, param(c, "id"))));
me.delete("/blocks/:id", (c) => ok(c, safety.unblock(c.get("session").actor, param(c, "id"))));

/** A fault in someone's browser, so that it is known before they have to tell. */
me.post("/faults", async (c) => {
  const input = await body(c, z.object({ message: z.string().trim().min(1).max(2000), stack: z.string().max(10_000).optional(), place: z.string().max(500) }));
  await auth.limit(`fault:${uid(c)}`, 20, 3600);
  return ok(c, browserFault(input));
});

me.get("/notifications", async (c) => {
  // An app that does not say it knows summaries is not sent any: they have no card to open.
  const { before, unread, summaries: known } = query(c, z.object({ before: date.optional(), unread: z.stringbool().optional(), summaries: z.stringbool().optional() }));
  background("reminders", maybeRunReminders);
  const wanted = sql`${t.notifications.listed} and ${t.notifications.createdAt} <= now() and ${known ? sql`true` : sql`${t.notifications.cardId} is not null`} and (${t.notifications.actorId} is null or ${t.notifications.actorId} not in (select b.blocked_id from user_blocks b where b.user_id = ${uid(c)}))`;
  const actor = sql<string | null>`(select name from users a where a.id = ${t.notifications.actorId})`;
  const [items, [count]] = await Promise.all([
    db.select({
      id: t.notifications.id, type: t.notifications.type, data: t.notifications.data, readAt: t.notifications.readAt, createdAt: t.notifications.createdAt,
      workspaceId: t.notifications.workspaceId, boardId: t.notifications.boardId, cardId: t.notifications.cardId,
      actorId: t.notifications.actorId, actor, cardTitle: t.cards.title, cardNumber: t.cards.number, boardName: t.boards.name, workspaceName: t.workspaces.name,
    }).from(t.notifications).leftJoin(t.cards, eq(t.cards.id, t.notifications.cardId)).leftJoin(t.boards, eq(t.boards.id, t.cards.boardId))
      .innerJoin(t.workspaces, eq(t.workspaces.id, t.notifications.workspaceId))
      // Leaving a workspace also ends access to what was said in it.
      .innerJoin(t.members, and(eq(t.members.workspaceId, t.notifications.workspaceId), eq(t.members.userId, t.notifications.userId)))
      .where(and(eq(t.notifications.userId, uid(c)), wanted, unread ? isNull(t.notifications.readAt) : undefined, before ? sql`${t.notifications.createdAt} < ${before.toISOString()}` : undefined))
      .orderBy(desc(t.notifications.createdAt)).limit(50),
    db.select({ unread: sql<number>`count(*)::int` }).from(t.notifications)
      .innerJoin(t.members, and(eq(t.members.workspaceId, t.notifications.workspaceId), eq(t.members.userId, t.notifications.userId)))
      .where(and(eq(t.notifications.userId, uid(c)), wanted, isNull(t.notifications.readAt))),
  ]);
  return c.json({ items, unread: count.unread });
});
me.post("/notifications/read", async (c) => {
  const input = await body(c, z.object({ ids: z.array(uuid).max(200).optional(), cardId: uuid.optional(), all: z.boolean().optional() }));
  if (!input.ids && !input.cardId && !input.all) throw new AppError("invalid");
  await db.update(t.notifications).set({ readAt: new Date() }).where(and(
    eq(t.notifications.userId, uid(c)), isNull(t.notifications.readAt),
    // Whoever has the card before them sees what is about to be told; the other lists hold only what has been.
    input.cardId ? undefined : and(eq(t.notifications.listed, true), sql`${t.notifications.createdAt} <= now()`),
    input.ids ? sql`${t.notifications.id} in ${input.ids.length ? input.ids : [null]}` : undefined,
    input.cardId ? eq(t.notifications.cardId, input.cardId) : undefined));
  return c.json({ ok: true });
});

me.post("/devices", async (c) => {
  const input = await body(c, z.object({ token: z.string().min(10).max(500), platform: z.enum(["ios", "android"]), locale: locale.default("tr") }));
  const values = { ...input, userId: uid(c), sessionId: c.get("session").sessionId };
  // A phone handed to someone else must stop receiving the previous person's notifications.
  await db.insert(t.devices).values(values).onConflictDoUpdate({ target: t.devices.token, set: values });
  return c.json({ ok: true });
});

me.get("/keys", async (c) => c.json(await db.select({
  id: t.apiKeys.id, name: t.apiKeys.name, prefix: t.apiKeys.prefix, scope: t.apiKeys.scope, contacts: t.apiKeys.contacts, workspaceId: t.apiKeys.workspaceId,
  expiresAt: t.apiKeys.expiresAt, lastUsedAt: t.apiKeys.lastUsedAt, createdAt: t.apiKeys.createdAt,
}).from(t.apiKeys).where(eq(t.apiKeys.userId, uid(c))).orderBy(desc(t.apiKeys.createdAt))));
me.post("/keys", async (c) => {
  const input = await body(c, z.object({ name, workspaceId: uuid, scope: z.enum(["read", "write"]).default("read"), contacts: z.boolean().default(false), days: z.number().int().min(1).max(3650).nullable().default(365) }));
  await enter(c.get("session").actor, input.workspaceId);
  const token = newToken(auth.API_KEY_PREFIX);
  const { days, ...values } = input;
  await db.insert(t.apiKeys).values({ ...values, userId: uid(c), prefix: token.slice(0, 10), tokenHash: hashToken(token), expiresAt: days ? new Date(Date.now() + days * 86_400_000) : null });
  // Shown once; only its digest is kept.
  return c.json({ token }, 201);
});
me.delete("/keys/:id", async (c) => {
  await db.delete(t.apiKeys).where(and(eq(t.apiKeys.userId, uid(c)), eq(t.apiKeys.id, param(c, "id"))));
  return c.json({ ok: true });
});
me.get("/chatgpt", async (c) => c.json(await chatgpt.readPlan(uid(c))));
me.post("/chatgpt/start", async (c) => c.json(await chatgpt.startPlan(uid(c))));
me.post("/chatgpt/finish", async (c) => c.json(await chatgpt.finishPlan(uid(c), (await body(c, z.object({ address: z.string().min(1).max(8000) }))).address)));
me.get("/chatgpt/models", async (c) => c.json(await chatgpt.planModels(uid(c))));
me.patch("/chatgpt", async (c) => ok(c, chatgpt.setPlanModel(uid(c), (await body(c, z.object({ model: z.string().min(1).max(200) }))).model)));
me.delete("/chatgpt", async (c) => c.json(await chatgpt.endPlan(uid(c))));
api.route("/me", me);

api.put("/uploads/:id", async (c) => {
  const length = Number(c.req.header("content-length") ?? 0);
  if (length > env.maxUploadBytes) throw new AppError("file_too_large");
  await files.receiveUpload(c.get("session").actor, param(c, "id"), c.req.raw);
  return c.json({ ok: true });
});

/* ---- running the server ----------------------------------------------------- */
const run = new Hono<Env>();
run.use(async (c, next) => { await admin.requireAdmin(c.get("session").actor); await next(); });
const who = (c: C) => c.get("session").actor;
run.get("/people", async (c) => c.json(await admin.listPeople()));
run.post("/people", async (c) => {
  const input = await body(c, z.object({ name, email, password, isAdmin: z.boolean().default(false), locale: locale.optional(), workspaceId: uuid.nullish(), role: z.enum(["owner", "admin", "member"]).default("member") }));
  return c.json(await admin.addPerson(who(c), { ...input, locale: input.locale ?? language(c) }), 201);
});
run.patch("/people/:id", async (c) => ok(c, admin.updatePerson(who(c), param(c, "id"), await body(c, z.object({ name: name.optional(), email: email.optional(), isAdmin: z.boolean().optional(), disabled: z.boolean().optional() })))));
run.post("/people/:id/password", async (c) => c.json(await admin.setPassword(who(c), param(c, "id"), (await body(c, z.object({ password }))).password)));
run.delete("/people/:id", (c) => ok(c, admin.removePerson(who(c), param(c, "id"))));
run.get("/reports", async (c) => { const input = query(c, z.object({ resolved: z.stringbool().default(false), before: date.optional() })); return c.json(await admin.listReports(input.resolved, input.before)); });
run.patch("/reports/:id", async (c) => ok(c, admin.resolveReport(who(c), param(c, "id"), (await body(c, z.object({ resolved: z.boolean() }))).resolved)));
run.delete("/reports/:id/content", (c) => ok(c, admin.removeReported(who(c), param(c, "id"))));
run.get("/stats", async (c) => c.json(await admin.readStats((await preferences(uid(c))).timeZone)));
run.get("/events", async (c) => { const input = query(c, z.object({ kind: z.enum(["account", "work"]).default("account"), before: z.coerce.number().int().optional() })); return c.json(await admin.listEvents(input.kind, input.before)); });
const apiKey = z.string().trim().min(1).max(500);
const model = z.string().trim().min(1).max(200);
const target = z.object({ id: uuid.optional(), preset: z.string().max(40), baseUrl: z.string().max(500).nullish(), apiKey: apiKey.nullish(), model: model.optional(), contextTokens: z.number().int().min(2000).max(10_000_000).nullish() });
const profile = target.omit({ id: true }).extend({ name, model, enabled: z.boolean().default(true) });
run.get("/ai", async (c) => c.json(await providers.readServerAi()));
run.patch("/ai", async (c) => {
  const input = await body(c, z.object({ active: uuid.nullable().optional(), rules: z.string().max(8000).nullable().optional(), limit: z.object({ dailyQuestions: z.number().int().min(1).max(100_000).nullable() }).optional() }));
  if (input.active !== undefined) await providers.activateProfile(who(c), input.active);
  if (input.rules !== undefined) await providers.saveAiRules(who(c), input.rules);
  if (input.limit) await providers.saveAiLimit(who(c), input.limit);
  return c.json({ ok: true });
});
run.post("/ai/profiles", async (c) => c.json(await providers.saveProfile(who(c), null, await body(c, profile)), 201));
run.patch("/ai/profiles/:id", async (c) => c.json(await providers.saveProfile(who(c), param(c, "id"), await body(c, profile))));
run.delete("/ai/profiles/:id", (c) => ok(c, providers.removeProfile(who(c), param(c, "id"))));
run.post("/ai/signin", async (c) => c.json(await subscription.startLogin(who(c))));
run.post("/ai/signin/poll", async (c) => c.json(await subscription.finishLogin(who(c), await body(c, z.object({ login: z.string().max(2000), id: uuid.optional(), name, model })))));
run.delete("/ai/profiles/:id/signin", async (c) => c.json(await subscription.endLogin(who(c), param(c, "id"))));
run.post("/ai/models", async (c) => c.json(await providers.listServerModels(who(c), await body(c, target))));
run.post("/ai/test", async (c) => c.json(await testConnection(who(c), await body(c, target.extend({ model })))));
run.post("/ai/scan", async (c) => c.json(await providers.scanLocal(who(c))));
run.get("/settings", async (c) => c.json(await readServer()));
run.patch("/settings", async (c) => ok(c, saveServer(who(c), await body(c, z.object({ quietSeconds: z.number().int().min(0).max(600).refine((value) => value === 0 || value >= 5) })))));
run.get("/faults", async (c) => c.json(await admin.listFaults()));
run.delete("/faults", (c) => ok(c, admin.clearFaults()));
run.delete("/faults/:id", (c) => ok(c, admin.clearFaults(c.req.param("id"))));
api.route("/admin", run);

/* ---- inside a workspace ---------------------------------------------------- */
/** What a key may do is what the screen that made it says: read, and with "write" work on cards. Everything else needs the person. */
const KEY_READS = /^\/(sync|home|activity|cards(\/[^/]+(\/files\/[^/]+)?)?)?$/;
const KEY_WRITES = /^(POST \/cards(\/[^/]+\/(move|subtasks|comments|files|files\/[^/]+\/done))?|PATCH \/cards\/[^/]+(\/(subtasks|comments)\/[^/]+)?|DELETE \/cards\/[^/]+\/(subtasks|comments)\/[^/]+)$/;
function assertKeyMay(c: C) {
  const path = c.req.path.replace(/^\/api\/w\/[^/]+/, "").replace(/\/$/, "") || "/";
  const reading = ["GET", "HEAD"].includes(c.req.method);
  if (!reading && c.get("session").actor.key?.scope === "read") throw new AppError("read_only_key");
  if (!(reading ? KEY_READS.test(path) : KEY_WRITES.test(`${c.req.method} ${path}`))) throw new AppError("forbidden", "API keys cannot do this");
}
const w = new Hono<Env>();
w.use(async (c, next) => {
  const { actor } = c.get("session");
  if (actor.key) assertKeyMay(c);
  c.set("ctx", await enter(actor, param(c, "ws")));
  await next();
});
const cx = (c: C) => c.get("ctx");

w.get("/", async (c) => c.json(await workspaces.bootstrap(cx(c))));
w.patch("/", async (c) => ok(c, workspaces.renameWorkspace(cx(c), (await body(c, z.object({ name }))).name)));
w.delete("/", (c) => ok(c, workspaces.deleteWorkspace(cx(c))));
w.get("/sync", async (c) => c.json(await workspaces.changesSince(cx(c), query(c, z.object({ since: z.coerce.number().int().min(0) })).since)));
w.get("/home", async (c) => c.json(await cards.home(cx(c), (await preferences(cx(c).userId)).timeZone)));
/** Everything that happened, sifted. An address of its own: a server without it says so, where /activity would leave out the filters in silence. */
w.get("/events", async (c) => {
  const { limit, kinds, ...filter } = query(c, z.object({
    q: z.string().max(200).optional(), actorIds: ids.optional(), boardIds: ids.optional(), kinds: z.string().transform((value) => value.split(",").filter(Boolean)).pipe(z.array(z.enum(Object.keys(EVENT_KINDS) as [EventKind, ...EventKind[]]))).optional(),
    from: z.coerce.date().optional(), to: z.coerce.date().optional(), before: z.coerce.number().int().optional(), limit: z.coerce.number().int().min(1).max(100).default(50),
  }));
  const items = await cards.listActivity(cx(c), { ...filter, kinds, limit: limit + 1 });
  return c.json({ items: items.slice(0, limit), more: items.length > limit });
});
w.get("/activity", async (c) => c.json(await cards.listActivity(cx(c), query(c, z.object({ boardId: uuid.optional(), of: z.enum(["mine", "followed"]).optional(), before: z.coerce.number().int().optional(), limit: z.coerce.number().int().min(1).max(200).optional() })))));

w.patch("/members/:id", async (c) => ok(c, workspaces.setMemberRole(cx(c), param(c, "id"), (await body(c, z.object({ role: z.enum(["owner", "admin", "member"]) }))).role)));
w.delete("/members/:id", (c) => ok(c, workspaces.removeMember(cx(c), param(c, "id"))));
w.post("/reports", async (c) => ok(c, safety.makeReport(cx(c), await body(c, z.object({
  kind: z.enum(["comment", "file", "person"]), targetId: uuid, reason: z.enum(["rude", "private", "unrelated", "other"]), note: optionalText(1000),
})))));
const about = z.union([z.enum(["me", "workspace"]), uuid]);
w.get("/summary", async (c) => c.json(await summaries.readSummary(cx(c), query(c, z.object({ about, period: z.enum(PERIODS), which: z.enum(["current", "last"]).default("current"), from: date.optional(), to: date.optional(), lang: locale.optional() })))));
w.get("/summaries", async (c) => c.json(await summaries.listSummaries(cx(c))));
w.put("/summaries", async (c) => ok(c, summaries.chooseSummary(cx(c), await body(c, z.object({ about, period: z.enum(PERIODS), via: z.enum(["mail", "md"]).nullable() })))));
w.get("/invites", async (c) => c.json(await workspaces.listInvites(cx(c))));
w.post("/invites", async (c) => {
  const input = await body(c, z.object({ email, role: z.enum(["owner", "admin", "member"]).default("member") }));
  return c.json(await workspaces.invite(cx(c), input.email, input.role), 201);
});
w.delete("/invites/:id", (c) => ok(c, workspaces.revokeInvite(cx(c), param(c, "id"))));

w.post("/boards", async (c) => {
  const input = await body(c, z.object({ ...given, columnIds: z.array(uuid).max(5).optional(), name, color: color.default("sage"), locale: locale.optional() }));
  return c.json(await boards.createBoard(cx(c), { ...input, locale: input.locale ?? language(c) }), 201);
});
w.patch("/boards/:id", async (c) => ok(c, boards.updateBoard(cx(c), param(c, "id"), await body(c, z.object({ name: name.optional(), color: color.optional(), archived: z.boolean().optional(), beforeId: uuid.nullable().optional() })))));
w.delete("/boards/:id", (c) => ok(c, boards.deleteBoard(cx(c), param(c, "id"))));
w.post("/boards/:id/columns", async (c) => c.json(await boards.createColumn(cx(c), param(c, "id"), await body(c, z.object({ ...given, name, kind: kind.default("normal") }))), 201));
w.patch("/boards/:id/columns/:column", async (c) => ok(c, boards.updateColumn(cx(c), param(c, "id"), param(c, "column"), await body(c, z.object({ name: name.optional(), kind: kind.optional(), beforeId: uuid.nullable().optional() })))));
w.delete("/boards/:id/columns/:column", (c) => ok(c, boards.deleteColumn(cx(c), param(c, "id"), param(c, "column"), query(c, z.object({ moveTo: uuid.optional() })).moveTo)));

const ids = z.string().transform((value) => value.split(",").filter(Boolean)).pipe(z.array(uuid).max(50));
const filter = z.object({
  q: z.string().max(200).optional(), ids: ids.optional(), boardIds: ids.optional(), columnId: uuid.optional(), assigneeIds: z.string().transform((value) => value.split(",").filter(Boolean)).pipe(z.array(z.union([uuid, z.literal("none")])).max(50)).optional(), watcherId: uuid.optional(), involvedId: uuid.optional(),
  labelIds: ids.optional(), organizationIds: ids.optional(), status: z.enum(["open", "done", "cancelled", "all"]).optional(), due: z.enum(["overdue", "today", "week", "none", "any"]).optional(),
  dueFrom: date.optional(), dueTo: date.optional(), staleDays: z.coerce.number().int().min(1).max(365).optional(), archived: z.stringbool().optional(),
  sort: z.enum(["activity", "moved", "due", "created", "title", "position"]).optional(), limit: z.coerce.number().int().min(1).max(1000).optional(), offset: z.coerce.number().int().min(0).optional(),
});
w.get("/cards", async (c) => c.json(await cards.listCards(cx(c), { ...query(c, filter), timeZone: (await preferences(cx(c).userId)).timeZone })));

const details = z.object({
  title: z.string().trim().min(1).max(300), description: z.string().max(50_000), startAt: date.nullable(), dueAt: date.nullable(), dueHasTime: z.boolean(),
  remindMinutes: z.number().int().min(0).max(43_200).nullable(), organizationId: uuid.nullable(), contactId: uuid.nullable(), archived: z.boolean(),
  assigneeIds: z.array(uuid).max(50), watcherIds: z.array(uuid).max(50), labelIds: z.array(uuid).max(50), watching: z.boolean(),
  descriptionWas: z.string().max(50_000), assign: z.array(uuid).max(50), unassign: z.array(uuid).max(50), addLabels: z.array(uuid).max(50), removeLabels: z.array(uuid).max(50),
}).partial();
w.post("/cards", async (c) => c.json(await cards.createCard(cx(c), await body(c, details.pick({ description: true, dueAt: true, dueHasTime: true, remindMinutes: true, organizationId: true, contactId: true, assigneeIds: true, labelIds: true })
  .extend({ id: uuid.optional(), boardId: uuid.optional(), columnId: uuid.optional(), title: details.shape.title.unwrap(), top: z.boolean().optional() }))), 201));
w.get("/cards/:id", async (c) => c.json(await cards.getCard(cx(c), param(c, "id"))));
w.patch("/cards/:id", async (c) => ok(c, cards.updateCard(cx(c), param(c, "id"), await body(c, details))));
w.post("/cards/:id/move", async (c) => c.json(await cards.moveCard(cx(c), param(c, "id"), await body(c, z.object({ columnId: uuid, beforeId: uuid.nullable().optional(), version: z.number().int().optional(), fromColumnId: uuid.optional() })))));
w.delete("/cards/:id", (c) => ok(c, cards.deleteCard(cx(c), param(c, "id"))));

const title = z.string().trim().min(1).max(300);
w.post("/cards/:id/subtasks", async (c) => c.json(await cards.addSubtask(cx(c), param(c, "id"), await body(c, z.object({ ...given, title }))), 201));
w.patch("/cards/:id/subtasks/:sub", async (c) => ok(c, cards.updateSubtask(cx(c), param(c, "id"), param(c, "sub"), await body(c, z.object({ title: title.optional(), done: z.boolean().optional(), assigneeId: uuid.nullable().optional(), beforeId: uuid.nullable().optional() })))));
w.delete("/cards/:id/subtasks/:sub", (c) => ok(c, cards.deleteSubtask(cx(c), param(c, "id"), param(c, "sub"))));

const text = z.object({ body: z.string().trim().min(1).max(10_000) });
w.post("/cards/:id/comments", async (c) => {
  const ctx = cx(c);
  const cardId = param(c, "id");
  const input = await body(c, text.extend(given));
  const { asksAssistant, ...comment } = await cards.addComment(ctx, cardId, input.body, { id: input.id });
  if (asksAssistant) background("assistant", async () => answerInComment(ctx, cardId, input.body, await preferences(ctx.userId)));
  return c.json({ ...comment, asksAssistant }, 201);
});
w.patch("/cards/:id/comments/:comment", async (c) => ok(c, cards.updateComment(cx(c), param(c, "id"), param(c, "comment"), (await body(c, text)).body)));
w.delete("/cards/:id/comments/:comment", (c) => ok(c, cards.deleteComment(cx(c), param(c, "id"), param(c, "comment"))));

const upload = z.object({
  ...given, name: z.string().trim().min(1).max(200).transform((value) => value.replace(/[\u0000-\u001f/\\]/g, "_")), mime: z.string().max(150).transform((value) => (/^[\w.+-]+\/[\w.+-]+$/.test(value) ? value : "application/octet-stream")),
  size: z.number().int().min(1),
});
w.post("/cards/:id/files", async (c) => c.json(await files.startUpload(cx(c), param(c, "id"), await body(c, upload)), 201));
w.post("/cards/:id/files/:file/done", (c) => ok(c, files.finishUpload(cx(c), param(c, "id"), param(c, "file"))));
const sendFile = async (c: Context, file: Awaited<ReturnType<typeof files.openFile>>) => {
  if ("redirect" in file) return c.redirect(file.redirect, 302);
  return new Response(file.stream, { headers: {
    "content-type": file.mime, "content-length": String(file.size), "content-disposition": file.disposition,
    "x-content-type-options": "nosniff", "content-security-policy": "sandbox; default-src 'none'; style-src 'unsafe-inline'", "cache-control": "private, max-age=300",
  } });
};
w.get("/cards/:id/files/:file", async (c) => sendFile(c, await files.openFile(cx(c), param(c, "id"), param(c, "file"), c.req.query("download") === "1")));
w.delete("/cards/:id/files/:file", (c) => ok(c, files.removeFile(cx(c), param(c, "id"), param(c, "file"))));

// Every file of the workspace, those on cards included. What is added here belongs to no card.
w.get("/files", async (c) => c.json(await files.listFiles(cx(c), query(c, z.object({
  q: z.string().max(200).optional(), kind: z.enum(["image", "document", "other"]).optional(), place: z.enum(["card", "loose"]).optional(),
  limit: z.coerce.number().int().min(1).max(1000).default(60), offset: z.coerce.number().int().min(0).default(0),
})))));
w.post("/files", async (c) => c.json(await files.startUpload(cx(c), null, await body(c, upload)), 201));
w.post("/files/:file/done", (c) => ok(c, files.finishUpload(cx(c), null, param(c, "file"))));
w.get("/files/:file", async (c) => sendFile(c, await files.openFile(cx(c), undefined, param(c, "file"), c.req.query("download") === "1")));
w.delete("/files/:file", (c) => ok(c, files.removeFile(cx(c), undefined, param(c, "file"))));

const label = z.object({ name: z.string().trim().min(1).max(60), color });
w.post("/labels", async (c) => c.json(await directory.createLabel(cx(c), await body(c, label.extend(given))), 201));
w.patch("/labels/:id", async (c) => ok(c, directory.updateLabel(cx(c), param(c, "id"), await body(c, label))));
w.delete("/labels/:id", (c) => ok(c, directory.deleteLabel(cx(c), param(c, "id"))));

const organization = z.object({
  name, kind: z.enum(["municipality", "company", "other"]).optional(), phone: optionalText(40), email: optionalText(200), address: optionalText(500),
  lat: z.number().min(-90).max(90).nullish(), lng: z.number().min(-180).max(180).nullish(), notes: optionalText(5000),
});
const contact = z.object({ name, title: optionalText(120), phone: optionalText(40), email: optionalText(200) });
w.post("/organizations", async (c) => c.json(await directory.createOrganization(cx(c), await body(c, organization.extend(given))), 201));
w.patch("/organizations/:id", async (c) => ok(c, directory.updateOrganization(cx(c), param(c, "id"), await body(c, organization))));
w.delete("/organizations/:id", (c) => ok(c, directory.deleteOrganization(cx(c), param(c, "id"))));
w.post("/organizations/:id/contacts", async (c) => c.json(await directory.createContact(cx(c), { ...(await body(c, contact.extend(given))), organizationId: param(c, "id") }), 201));
w.post("/contacts", async (c) => c.json(await directory.createContact(cx(c), await body(c, contact.extend({ ...given, organizationId: uuid.nullish() }))), 201));
w.patch("/contacts/:id", async (c) => ok(c, directory.updateContact(cx(c), param(c, "id"), await body(c, contact.extend({ organizationId: uuid.nullable().optional() })))));
w.delete("/contacts/:id", (c) => ok(c, directory.deleteContact(cx(c), param(c, "id"))));

const provider = z.string().max(40);
w.get("/ai", async (c) => c.json(await providers.readAiSettings(cx(c))));
w.post("/ai/models", async (c) => { const input = await body(c, z.object({ provider, apiKey })); return c.json(await providers.listModels(cx(c), input.provider, input.apiKey)); });
w.put("/ai", async (c) => ok(c, providers.saveAiSettings(cx(c), await body(c, z.object({ provider, model, apiKey: apiKey.optional() })))));
w.delete("/ai", (c) => ok(c, providers.deleteAiSettings(cx(c))));
w.post("/ai/ask", async (c) => {
  const input = await body(c, z.object({
    boardId: uuid.optional(), provider: uuid.or(z.enum(["chatgpt", "usual"])).optional(), /** The conversation it belongs to, new or known. */ talk: uuid.optional(), question: z.string().trim().min(1).max(4000).optional(),
    /** Phones up to 1.0 send the whole conversation, which is then kept nowhere. */
    turns: z.array(z.object({ role: z.enum(["user", "assistant"]), content: z.string().min(1).max(20_000) })).min(1).max(20).optional(),
  }));
  const scope = { ...(await preferences(cx(c).userId)), boardId: input.boardId };
  if (input.talk && input.question) return c.json({ answer: await talks.askInTalk(cx(c), input.talk, input.question, scope, input.provider) });
  if (input.turns?.at(-1)?.role !== "user") throw new AppError("invalid");
  return c.json({ answer: await ask(cx(c), input.turns, scope, undefined, input.provider) });
});
w.get("/ai/talks", async (c) => c.json({ talks: await talks.listTalks(cx(c)) }));
w.get("/ai/talks/:id", async (c) => c.json(await talks.getTalk(cx(c), param(c, "id"))));
w.delete("/ai/talks/:id", (c) => ok(c, talks.deleteTalk(cx(c), param(c, "id"))));
api.route("/w/:ws", w);

export default api;
