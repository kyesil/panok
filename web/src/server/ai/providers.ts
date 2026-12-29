import Anthropic from "@anthropic-ai/sdk";
import { and, asc, eq, lt, sql } from "drizzle-orm";
import OpenAI from "openai";
import { PRESETS, presetOf, tidyUrl, WORKSPACE_PRESETS, type Preset, type PresetKind } from "../../lib/ai-presets";
import { decrypt, encrypt } from "../crypto";
import { db, t, type Tx } from "../db";
import { DAILY_QUESTIONS } from "../db/schema";
import { AppError, found } from "../errors";
import { fault } from "../faults";
import { requireRole, type Actor, type Ctx } from "../services/access";
import { limit } from "../services/auth";
import { record } from "../services/events";
import { planOpen } from "./chatgpt";
import { codexModels, forget, headersFor, signedIn } from "./subscription";

/** All it takes to reach a model. */
export type Link = { kind: PresetKind; baseUrl: string; apiKey: string; model: string; contextTokens: number | null; /** Someone's ChatGPT plan, which takes less than the API does. */ plan?: boolean; /** Which ChatGPT account a subscription belongs to. */ account?: string | null };
const TIMEOUT = 120_000;
/** Servers without a key still want the field filled. */
const NO_KEY = "none";
const purpose = (workspaceId: string) => `ai-key:${workspaceId}`;
/** By preset, not by profile: that is how the keys were sealed before there were profiles. */
const serverPurpose = (preset: string) => `server-ai-key:${preset}`;
export const openai = (link: Pick<Link, "kind" | "baseUrl" | "apiKey" | "plan" | "account">, timeout = TIMEOUT) => new OpenAI({
  apiKey: link.apiKey || NO_KEY, baseURL: link.baseUrl, timeout, ...((link.plan || link.kind === "codex") && { maxRetries: 0 }),
  ...(link.kind === "codex" && { defaultHeaders: headersFor(link.account) }),
  ...(/\.azure\.com$/.test(new URL(link.baseUrl).hostname) && { defaultHeaders: { "api-key": link.apiKey } }),
});
export const anthropic = (link: Pick<Link, "baseUrl" | "apiKey">, timeout = TIMEOUT) => new Anthropic({ apiKey: link.apiKey || NO_KEY, baseURL: link.baseUrl, timeout });

export function translate(error: unknown): AppError {
  if (error instanceof AppError) return error;
  if (error instanceof Anthropic.AuthenticationError || error instanceof OpenAI.AuthenticationError
    || error instanceof Anthropic.PermissionDeniedError || error instanceof OpenAI.PermissionDeniedError) return new AppError("ai_key_rejected");
  if (error instanceof Anthropic.RateLimitError || error instanceof OpenAI.RateLimitError) return new AppError("ai_failed", "The provider's rate limit or credit was reached");
  if (error instanceof Anthropic.APIConnectionError || error instanceof OpenAI.APIConnectionError) return new AppError("ai_failed", "The address could not be reached");
  fault("ai", error);
  if (error instanceof Anthropic.APIError || error instanceof OpenAI.APIError) return new AppError("ai_failed", error.message.slice(0, 300));
  return new AppError("ai_failed");
}

async function modelsOf(userId: string, link: Pick<Link, "kind" | "baseUrl" | "apiKey" | "account">) {
  await limit(`ai-models:${userId}`, 60, 3600);
  if (link.kind === "codex") return codexModels(link);
  const ids: string[] = [];
  try {
    if (link.kind === "anthropic") for await (const model of anthropic(link, 20_000).models.list()) ids.push(model.id);
    else for await (const model of openai(link, 20_000).models.list()) ids.push(model.id);
  } catch (error) { throw translate(error); }
  return ids;
}

/* ---- a workspace's own key --------------------------------------------------- */
const cloud = (id: string) => { const preset = WORKSPACE_PRESETS.find((item) => item.id === id); if (!preset) throw new AppError("invalid", "Unknown provider"); return preset; };

/** Lists what the key can use. Doubles as the check that the key works. */
export async function listModels(ctx: Ctx, provider: string, apiKey: string) {
  requireRole(ctx, "admin");
  const preset = cloud(provider);
  return modelsOf(ctx.userId, { kind: preset.kind, baseUrl: preset.url, apiKey });
}

export async function saveAiSettings(ctx: Ctx, input: { provider: string; model: string; apiKey?: string }) {
  requireRole(ctx, "admin");
  const { model, apiKey } = input, provider = cloud(input.provider).id;
  const [current] = await db.select().from(t.aiSettings).where(eq(t.aiSettings.workspaceId, ctx.workspaceId));
  if (!apiKey && current?.provider !== provider) throw new AppError("invalid", "A key is needed for this provider");
  const values = {
    provider, model, updatedAt: new Date(),
    ...(apiKey ? { keySealed: encrypt(apiKey, purpose(ctx.workspaceId)), keyHint: apiKey.slice(-4) } : { keySealed: current.keySealed, keyHint: current.keyHint }),
  };
  await db.insert(t.aiSettings).values({ workspaceId: ctx.workspaceId, ...values }).onConflictDoUpdate({ target: t.aiSettings.workspaceId, set: values });
}

export async function readAiSettings(ctx: Ctx) {
  const [row] = await db.select().from(t.aiSettings).where(eq(t.aiSettings.workspaceId, ctx.workspaceId));
  // The key itself never leaves the server again.
  return row ? { provider: row.provider, model: row.model, keyHint: row.keyHint } : null;
}

export async function deleteAiSettings(ctx: Ctx) {
  requireRole(ctx, "admin");
  await db.delete(t.aiSettings).where(eq(t.aiSettings.workspaceId, ctx.workspaceId));
}

/* ---- for the whole server ---------------------------------------------------- */
const SERVER = 1;
export const serverRow = async () => (await db.select().from(t.serverAi).where(eq(t.serverAi.id, SERVER)))[0];
/** The name this installation goes by at OpenAI. Made once. */
export async function hostId() {
  await db.insert(t.serverAi).values({ id: SERVER }).onConflictDoNothing();
  return (await serverRow())!.hostId;
}

const PROFILES = [asc(t.aiProviders.createdAt), asc(t.aiProviders.id)];
export async function readServerAi() {
  const [row, profiles] = await Promise.all([serverRow(), db.select().from(t.aiProviders).orderBy(...PROFILES)]);
  return { active: row?.providerId ?? null, profiles: profiles.map(({ keySealed: _, createdAt: __, updatedAt: ___, ...profile }) => profile), rules: row?.rules ?? null, dailyQuestions: row ? row.dailyQuestions : DAILY_QUESTIONS };
}

export type ProfileInput = { name: string; preset: string; baseUrl?: string | null; model: string; contextTokens?: number | null; enabled: boolean; /** Absent: the saved one stays. Null: it is removed. */ apiKey?: string | null };
/** Cloud machines hand out their own credentials at these addresses. */
const FORBIDDEN = /^(169\.254\.|metadata\.|\[?fd00:ec2:|\[?fe80:|\[?::ffff:(169\.254|a9fe))/i;
function addressOf(preset: Preset, typed: string | null | undefined) {
  let baseUrl: string | null;
  try { baseUrl = tidyUrl(preset, typed); } catch { throw new AppError("invalid", "This is not an address"); }
  if (!baseUrl && !preset.url) throw new AppError("invalid", "This provider needs an address");
  if (baseUrl && FORBIDDEN.test(new URL(baseUrl).hostname)) throw new AppError("invalid", "This address is not allowed");
  return baseUrl;
}
const known = (id: string) => { const preset = presetOf(id); if (!preset) throw new AppError("invalid", "Unknown provider"); return preset; };
const originOf = (preset: Preset, baseUrl: string | null) => new URL(baseUrl ?? preset.url).origin;

type Saved = typeof t.aiProviders.$inferSelect;
/** What a form describes, with the saved key where none was typed. A key goes only to the server it was given for. */
function linkOf(input: Pick<ProfileInput, "preset" | "baseUrl" | "apiKey"> & Partial<Pick<ProfileInput, "model" | "contextTokens">>, saved?: Saved): Link {
  const preset = known(input.preset);
  // Signed in, not given a key; and what it holds goes to OpenAI only.
  if (preset.kind === "codex") return { kind: preset.kind, baseUrl: preset.url, apiKey: "", model: input.model ?? "", contextTokens: input.contextTokens ?? null };
  const baseUrl = addressOf(preset, input.baseUrl);
  let apiKey = input.apiKey ?? "";
  if (input.apiKey === undefined && saved?.keySealed) {
    if (saved.preset !== preset.id || originOf(preset, saved.baseUrl) !== originOf(preset, baseUrl)) throw new AppError("invalid", "The address is another one now: type the key again");
    apiKey = decrypt(saved.keySealed, serverPurpose(saved.preset));
  }
  if (!apiKey && !preset.keyless) throw new AppError("invalid", "A key is needed for this provider");
  return { kind: preset.kind, baseUrl: baseUrl ?? preset.url, apiKey, model: input.model ?? "", contextTokens: input.contextTokens ?? null };
}
const saved = async (id: string | undefined) => (id ? found((await db.select().from(t.aiProviders).where(eq(t.aiProviders.id, id)))[0]) : undefined);
const withSignIn = async (link: Link, id: string | undefined): Promise<Link> => {
  if (link.kind !== "codex") return link;
  if (!id) throw new AppError("ai_signin");
  return { ...link, ...await signedIn(id) };
};
export const draftLink = async (input: Parameters<typeof linkOf>[0] & { id?: string }) => {
  const row = await saved(input.id);
  return withSignIn(linkOf(input, row), row?.preset === input.preset ? row.id : undefined);
};

export const listServerModels = async (actor: Actor, input: Parameters<typeof draftLink>[0]) => modelsOf(actor.userId, await draftLink(input));

const setServer = (tx: Tx, values: Partial<typeof t.serverAi.$inferInsert>) => tx.insert(t.serverAi).values({ id: SERVER, ...values }).onConflictDoUpdate({ target: t.serverAi.id, set: { ...values, updatedAt: new Date() } });
/** Every open screen learns that asking became possible, or stopped being so. */
const tellAll = (tx: Tx) => tx.execute(sql`with moved as (update workspaces set change_seq = change_seq + 1 returning id, change_seq) insert into changes (workspace_id, seq, scope) select id, change_seq, 'workspace' from moved`);

export async function saveProfile(actor: Actor, id: string | null, input: ProfileInput) {
  const before = await saved(id ?? undefined);
  const link = linkOf(input, before);
  if (link.kind === "codex") {
    if (before?.preset !== input.preset) throw new AppError("ai_signin");
    // Its sign-in is left out: it may be renewed at this very moment.
    return storeProfile(actor, before.id, { name: input.name, preset: input.preset, baseUrl: null, model: input.model, contextTokens: input.contextTokens ?? null, enabled: input.enabled });
  }
  return storeProfile(actor, before?.id ?? null, {
    name: input.name, preset: input.preset, baseUrl: addressOf(known(input.preset), input.baseUrl), model: input.model, contextTokens: input.contextTokens ?? null, enabled: input.enabled,
    keySealed: link.apiKey ? encrypt(link.apiKey, serverPurpose(input.preset)) : null, keyHint: link.apiKey ? link.apiKey.slice(-4) : null,
  });
}

type Stored = Pick<Saved, "name" | "preset" | "baseUrl" | "model" | "contextTokens" | "enabled"> & Partial<Pick<Saved, "keySealed" | "keyHint">>;
export function storeProfile(actor: Actor, before: string | null, input: Stored) {
  const { name, preset, baseUrl, model, contextTokens, enabled, keySealed, keyHint } = input;
  const values = { name, preset, baseUrl, model, contextTokens, enabled, keySealed, keyHint, updatedAt: new Date() };
  return db.transaction(async (tx) => {
    const [row] = before ? await tx.update(t.aiProviders).set(values).where(eq(t.aiProviders.id, before)).returning({ id: t.aiProviders.id })
      : await tx.insert(t.aiProviders).values(values).returning({ id: t.aiProviders.id });
    // The first one is put to use at once.
    if (!before && enabled && (await tx.select({ id: t.aiProviders.id }).from(t.aiProviders).limit(2)).length === 1) await setServer(tx, { providerId: row!.id });
    if (!enabled) await tx.update(t.serverAi).set({ providerId: null }).where(eq(t.serverAi.providerId, row!.id));
    await tellAll(tx);
    await record(tx, "ai.changed", { actorId: actor.userId });
    return { id: found(row).id };
  });
}

export async function removeProfile(actor: Actor, id: string) {
  const gone = await db.transaction(async (tx) => {
    const row = found((await tx.delete(t.aiProviders).where(eq(t.aiProviders.id, id)).returning())[0]);
    await tellAll(tx);
    await record(tx, "ai.changed", { actorId: actor.userId });
    return row;
  });
  if (gone.preset === "codex") await forget(gone.keySealed);
}

/** Null turns it off for every workspace without a key of its own; the connections stay. */
export const activateProfile = (actor: Actor, id: string | null) => db.transaction(async (tx) => {
  if (id && !(await tx.select().from(t.aiProviders).where(and(eq(t.aiProviders.id, id), eq(t.aiProviders.enabled, true)))).length) throw new AppError("invalid", "This connection is not open");
  await setServer(tx, { providerId: id });
  await tellAll(tx);
  await record(tx, "ai.changed", { actorId: actor.userId });
});

/** Null brings back the rules Panok comes with. */
export const saveAiRules = (actor: Actor, rules: string | null) => db.transaction(async (tx) => {
  await setServer(tx, { rules });
  await record(tx, "ai.rules", { actorId: actor.userId });
});

export const saveAiLimit = (actor: Actor, values: { dailyQuestions: number | null }) => db.transaction(async (tx) => {
  await setServer(tx, values);
  await record(tx, "ai.limit", { actorId: actor.userId });
});

/** One more question for this person today, or a refusal. A refused one is not counted. */
export async function countQuestion(userId: string, timeZone: string) {
  const row = await serverRow(), most = row ? row.dailyQuestions : DAILY_QUESTIONS;
  if (most === null) return;
  const key = `ai-day:${userId}:${new Intl.DateTimeFormat("en-CA", { timeZone }).format(new Date())}`;
  const counted = await db.insert(t.rateLimits).values({ key, count: 1, resetAt: new Date(Date.now() + 2 * 86_400_000) })
    .onConflictDoUpdate({ target: t.rateLimits.key, set: { count: sql`${t.rateLimits.count} + 1` }, setWhere: lt(t.rateLimits.count, most) }).returning({ count: t.rateLimits.count });
  if (!counted.length) throw new AppError("ai_daily_limit", `The limit is ${most} questions a day`);
}

/** Looks for model servers on the machine Panok runs on: directly, and from inside a container. */
export async function scanLocal(actor: Actor) {
  await limit(`ai-scan:${actor.userId}`, 30, 3600);
  const ports = new Map<string, Preset>();
  for (const preset of PRESETS) if (preset.group === "local") { const { port } = new URL(preset.url); if (!ports.has(port)) ports.set(port, preset); }
  const hits = await Promise.all([...ports].map(async ([port, preset]) => {
    for (const host of ["127.0.0.1", "host.docker.internal"]) {
      const baseUrl = `http://${host}:${port}/v1`;
      try {
        const response = await fetch(`${baseUrl}/models`, { signal: AbortSignal.timeout(1500), redirect: "error" });
        const models = ((await response.json()) as { data?: { id?: unknown }[] }).data;
        if (response.ok && Array.isArray(models)) return { preset: preset.id, baseUrl: tidyUrl(preset, baseUrl), models: models.map((model) => String(model.id)).slice(0, 200) };
      } catch { /* Nobody there. */ }
    }
    return null;
  }));
  return hits.filter((hit) => hit !== null);
}

/** The workspace's own key, or else the server's: the one chosen for this question, or the usual one. */
export async function connection(workspaceId: string, chosen?: string): Promise<Link> {
  const [own] = await db.select().from(t.aiSettings).where(eq(t.aiSettings.workspaceId, workspaceId));
  if (own) { const preset = cloud(own.provider); return { kind: preset.kind, baseUrl: preset.url, model: own.model, contextTokens: null, apiKey: decrypt(own.keySealed, purpose(workspaceId)) }; }
  const row = await serverRow();
  if (!row?.providerId) throw new AppError("ai_not_configured");
  const [profile] = await db.select().from(t.aiProviders).where(and(eq(t.aiProviders.id, chosen ?? row.providerId), eq(t.aiProviders.enabled, true)));
  if (!profile) throw new AppError("ai_not_configured");
  const { kind, url } = known(profile.preset);
  return withSignIn({ kind, baseUrl: profile.baseUrl ?? url, model: profile.model, contextTokens: profile.contextTokens, apiKey: profile.keySealed && kind !== "codex" ? decrypt(profile.keySealed, serverPurpose(profile.preset)) : "" }, profile.id);
}

/** What the interface of a workspace needs to know. */
export async function aiOf(tx: Tx, ctx: Ctx) {
  const [own] = await tx.select({ provider: t.aiSettings.provider, model: t.aiSettings.model }).from(t.aiSettings).where(eq(t.aiSettings.workspaceId, ctx.workspaceId));
  const [server] = own ? [] : await tx.select({ id: t.serverAi.providerId }).from(t.serverAi);
  // With nothing chosen for the server, asking is off, whatever is saved there.
  const open = server?.id ? await tx.select({ id: t.aiProviders.id, name: t.aiProviders.name, model: t.aiProviders.model, preset: t.aiProviders.preset }).from(t.aiProviders).where(eq(t.aiProviders.enabled, true)).orderBy(...PROFILES) : [];
  const usual = open.find((item) => item.id === server?.id);
  const [plan] = ctx.key || !await planOpen(ctx.userId) ? [] : await tx.select({ model: t.chatgptPlans.model }).from(t.chatgptPlans).where(and(eq(t.chatgptPlans.userId, ctx.userId), sql`${t.chatgptPlans.tokensSealed} is not null`));
  const base = own ? { ...own, shared: false } : usual ? { provider: usual.preset, model: usual.model, shared: true } : plan ? { provider: "chatgpt", model: plan.model ?? "", shared: false } : null;
  /** `shared`: the key is the server's, not this workspace's. `plan`: this person's own ChatGPT plan is signed in. */
  return base && { ...base, active: usual?.id ?? null, choices: usual ? open.map(({ preset: _, ...item }) => item) : [], plan: plan ? { model: plan.model ?? "" } : null };
}
