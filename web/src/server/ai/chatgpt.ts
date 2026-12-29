import { createHash, createPublicKey, verify } from "node:crypto";
import { eq } from "drizzle-orm";
import { decrypt, encrypt, newToken, safeEqual } from "../crypto";
import { db, t, type Tx } from "../db";
import { env } from "../env";
import { AppError } from "../errors";
import { fault } from "../faults";
import { limit } from "../services/auth";
import { hostId, type Link } from "./providers";

/**
 * A person's own ChatGPT plan, by the route OpenAI describes for open-source apps people host themselves:
 * https://developers.openai.com/siwc/token-sharing-open-source
 * It serves that person's own questions and nobody else's.
 */
const AUTHORIZE = "https://auth.openai.com/api/accounts/authorize";
const TOKEN = "https://auth.openai.com/api/accounts/oauth/token";
const ISSUER = "https://auth.openai.com";
const API = "https://api.openai.com/v1";
const SCOPE = "openid profile email offline_access resource.invoke chatgpt.tokens.use.direct";
const NEEDED = "chatgpt.tokens.use.direct";
const NEW_CLIENT = "dynamic_agent_client";
const ATTEMPT_MS = 15 * 60_000;

type Attempt = { state: string; nonce: string; verifier: string; redirect: string; clientId: string | null; at: number };
type Tokens = { access: string; refresh: string; id: string };
const attemptPurpose = (userId: string) => `chatgpt-attempt:${userId}`;
const tokenPurpose = (userId: string) => `chatgpt-tokens:${userId}`;
const planOf = async (userId: string) => (await db.select().from(t.chatgptPlans).where(eq(t.chatgptPlans.userId, userId)))[0];

/** Opened on the machine Panok runs on, the browser finds its way back by itself. Elsewhere it ends on an address that does not open, and the person brings that address back. */
export function callback() {
  const { hostname, port, protocol } = new URL(env.appUrl);
  const here = protocol === "http:" && ["localhost", "127.0.0.1"].includes(hostname);
  return { here, address: `http://127.0.0.1:${here ? port || 80 : 1455}/auth/callback` };
}

/** Whether this account may use a ChatGPT plan here. */
export async function planOpen(userId: string) {
  const who = env.chatgptPlan;
  if (who === "all" || !who.length) return who === "all";
  const [user] = await db.select({ email: t.users.email }).from(t.users).where(eq(t.users.id, userId));
  return !!user && who.includes(user.email.toLowerCase());
}
const assertOpen = async (userId: string) => { if (!await planOpen(userId)) throw new AppError("forbidden", "ChatGPT plans are not open to this account"); };

export async function readPlan(userId: string) {
  const row = await planOf(userId);
  return { open: await planOpen(userId), returns: callback().here, signedIn: !!row?.tokensSealed, email: row?.tokensSealed ? row.email : null, model: row?.model ?? null };
}

/** Where to send the browser. */
export async function startPlan(userId: string) {
  await assertOpen(userId);
  await limit(`chatgpt:${userId}`, 20, 3600);
  const row = await planOf(userId), redirect = callback().address;
  const attempt: Attempt = { state: newToken(), nonce: newToken(), verifier: newToken(), redirect, clientId: row?.clientId ?? null, at: Date.now() };
  const attemptSealed = encrypt(JSON.stringify(attempt), attemptPurpose(userId));
  await db.insert(t.chatgptPlans).values({ userId, attemptSealed }).onConflictDoUpdate({ target: t.chatgptPlans.userId, set: { attemptSealed } });
  const url = new URL(AUTHORIZE);
  url.search = new URLSearchParams({
    client_id: attempt.clientId ?? NEW_CLIENT, ...(attempt.clientId ? {} : { agent_name_hint: "Panok" }), ext_agent_host_id: `urn:uuid:${await hostId()}`,
    response_type: "code", redirect_uri: redirect, scope: SCOPE, resource: API, state: attempt.state, nonce: attempt.nonce,
    code_challenge: createHash("sha256").update(attempt.verifier).digest("base64url"), code_challenge_method: "S256",
    ...(attempt.clientId && row?.email ? { login_hint: row.email } : {}),
  }).toString();
  return { url: url.href };
}

const again = (message: string) => new AppError("plan_signin", message);
async function tokenCall(fields: Record<string, string>) {
  let response: Response;
  try { response = await fetch(TOKEN, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(fields).toString(), signal: AbortSignal.timeout(20_000) }); }
  catch { throw new AppError("ai_failed", "OpenAI could not be reached"); }
  const data = await response.json().catch(() => ({})) as Record<string, any>;
  if (response.ok) return data;
  const code = String(typeof data.error === "object" ? data.error?.code ?? data.error?.type : data.error ?? data.code ?? "");
  // Only these say the sign-in itself is over. Anything else may pass.
  if (/^(invalid_grant|invalid_refresh_token|token_expired|refresh_token_(expired|invalidated|reused))$/.test(code)) throw again(code);
  fault("ai", new Error(`ChatGPT sign-in answered ${response.status} ${code}`));
  throw new AppError("ai_failed", `OpenAI: ${response.status} ${code}`.trim());
}

/** The ID token says who signed in. It counts only when OpenAI signed it, for this client and this attempt. */
async function whoIs(token: string, clientId: string, nonce: string) {
  const part = (text: string | undefined) => JSON.parse(Buffer.from(text ?? "", "base64url").toString("utf8"));
  const [head, claims, signature] = token.split(".");
  let header: { alg?: string; kid?: string }, body: Record<string, any>;
  try { header = part(head); body = part(claims); } catch { throw again("The ID token cannot be read"); }
  const { keys } = await (await fetch(`${ISSUER}/.well-known/jwks.json`, { signal: AbortSignal.timeout(20_000) })).json() as { keys: (JsonWebKey & { kid?: string })[] };
  const jwk = keys.find((key) => key.kid === header.kid), data = Buffer.from(`${head}.${claims}`), sealed = Buffer.from(signature ?? "", "base64url");
  const key = jwk && createPublicKey({ key: jwk, format: "jwk" });
  const genuine = !!key && (header.alg === "RS256" && key.asymmetricKeyType === "rsa" ? verify("RSA-SHA256", data, key, sealed)
    : header.alg === "ES256" && key.asymmetricKeyType === "ec" ? verify("SHA256", data, { key, dsaEncoding: "ieee-p1363" }, sealed) : false);
  const audience = [body.aud].flat();
  if (!genuine || body.iss !== ISSUER || !audience.includes(clientId) || !(body.exp * 1000 > Date.now()) || !safeEqual(String(body.nonce), nonce) || !body.sub) throw again("The ID token was not accepted");
  return { subject: String(body.sub), email: body.email ? String(body.email) : null };
}

const sealed = (userId: string, data: Record<string, any>, old?: Tokens) => ({
  tokensSealed: encrypt(JSON.stringify({ access: data.access_token, refresh: data.refresh_token ?? old?.refresh, id: data.id_token ?? old?.id } satisfies Tokens), tokenPurpose(userId)),
  expiresAt: new Date(Date.now() + (Number(data.expires_in) || 3600) * 1000), updatedAt: new Date(),
});

/** `address` is where the browser ended up, with the code in it. */
export async function finishPlan(userId: string, address: string) {
  await assertOpen(userId);
  await limit(`chatgpt:${userId}`, 20, 3600);
  const row = await planOf(userId);
  if (!row?.attemptSealed) throw again("No sign-in is under way");
  const attempt = JSON.parse(decrypt(row.attemptSealed, attemptPurpose(userId))) as Attempt;
  let query: URLSearchParams;
  try { query = new URL(address.trim(), attempt.redirect).searchParams; } catch { throw new AppError("invalid", "This is not the address"); }
  if (Date.now() - attempt.at > ATTEMPT_MS) throw again("The sign-in took too long");
  if (!safeEqual(query.get("state") ?? "", attempt.state)) throw new AppError("invalid", "This address belongs to another sign-in");
  // One use each, whatever comes of it.
  await db.update(t.chatgptPlans).set({ attemptSealed: null }).where(eq(t.chatgptPlans.userId, userId));
  if (query.get("error")) throw new AppError(query.get("error") === "access_denied" ? "plan_denied" : "ai_failed", `OpenAI: ${query.get("error")!.slice(0, 100)}`);
  const issued = query.get("client_id"), code = query.get("code"), clientId = attempt.clientId ?? issued;
  if (!code || !clientId || clientId === NEW_CLIENT || (issued && issued !== clientId)) throw again("The sign-in is not complete");
  const data = await tokenCall({ grant_type: "authorization_code", client_id: clientId, code, code_verifier: attempt.verifier, redirect_uri: attempt.redirect, resource: API });
  const person = await whoIs(String(data.id_token ?? ""), clientId, attempt.nonce);
  if (attempt.clientId && row.subject && row.subject !== person.subject) throw new AppError("plan_other");
  if (!String(data.scope ?? "").split(" ").includes(NEEDED) || !data.refresh_token) throw new AppError("plan_denied");
  await db.update(t.chatgptPlans).set({ clientId, ...person, ...sealed(userId, data) }).where(eq(t.chatgptPlans.userId, userId));
  // Something to ask with from the start; the person can choose another.
  const models = await planModels(userId).catch(() => []);
  if (!models.some((model) => model.id === row.model) && models[0]) await setPlanModel(userId, models[0].id);
  return { ...await readPlan(userId), first: !row.subject };
}

/** A token that still works. One renewal at a time: each uses up the one before it. */
const fresh = (userId: string) => db.transaction(async (tx: Tx) => {
  const [row] = await tx.select().from(t.chatgptPlans).where(eq(t.chatgptPlans.userId, userId)).for("update");
  if (!row?.tokensSealed || !row.clientId) return { error: again("Not signed in") };
  const tokens = JSON.parse(decrypt(row.tokensSealed, tokenPurpose(userId))) as Tokens;
  if (row.expiresAt && row.expiresAt.getTime() - Date.now() > 2 * 60_000) return { access: tokens.access, row };
  try {
    const data = await tokenCall({ grant_type: "refresh_token", client_id: row.clientId, refresh_token: tokens.refresh, resource: API });
    await tx.update(t.chatgptPlans).set(sealed(userId, data, tokens)).where(eq(t.chatgptPlans.userId, userId));
    return { access: String(data.access_token), row };
  } catch (error) {
    if (error instanceof AppError && error.code === "plan_signin") await tx.update(t.chatgptPlans).set({ tokensSealed: null, expiresAt: null }).where(eq(t.chatgptPlans.userId, userId));
    // Handed back rather than thrown, so that signing out is kept.
    return { error };
  }
});
async function access(userId: string) {
  await assertOpen(userId);
  const got = await fresh(userId);
  if ("error" in got) throw got.error;
  return got;
}

export async function planModels(userId: string) {
  const { access: token } = await access(userId);
  const response = await fetch(`${API}/models`, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(20_000) }).catch(() => null);
  const data = await response?.json().catch(() => null) as { models?: { slug: string; display_name?: string; visibility?: string }[]; error?: { code?: string } } | null;
  if (!response?.ok) throw planError(data?.error?.code, response?.status) ?? new AppError("ai_failed", `OpenAI: ${response?.status ?? "no answer"}`);
  return (data?.models ?? []).filter((model) => model.visibility === "list").map((model) => ({ id: model.slug, name: model.display_name ?? model.slug }));
}
export const setPlanModel = async (userId: string, model: string) => { await db.update(t.chatgptPlans).set({ model, updatedAt: new Date() }).where(eq(t.chatgptPlans.userId, userId)); };

/** Null while the person has no plan signed in. */
export async function planLink(userId: string): Promise<Link | null> {
  if (!(await planOf(userId))?.tokensSealed || !await planOpen(userId)) return null;
  const { access: apiKey, row } = await access(userId);
  if (!row.model) throw new AppError("ai_failed", "No model is chosen for the ChatGPT plan");
  return { kind: "responses", baseUrl: API, apiKey, model: row.model, contextTokens: null, plan: true };
}

/** What OpenAI says about a plan, in our words. */
export function planError(code: string | null | undefined, status?: number) {
  if (code === "subscription_sharing_usage_limit_exceeded") return new AppError("plan_limit");
  if (code === "subscription_sharing_user_not_eligible") return new AppError("plan_denied");
  if (code === "subscription_sharing_invalid_user" || (!code && status === 401)) return again("OpenAI did not accept the sign-in");
  return code?.startsWith("subscription_sharing_") ? new AppError("ai_failed", code) : null;
}

/** Tells OpenAI that a sign-in is over. Says whether it was confirmed. */
export async function revoke(refresh: string, clientId: string) {
  try {
    const { revocation_endpoint: end } = await (await fetch(`${ISSUER}/.well-known/openid-configuration`, { signal: AbortSignal.timeout(10_000) })).json() as { revocation_endpoint: string };
    if (new URL(end).origin !== ISSUER) throw new Error("Unexpected address");
    return (await fetch(end, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ token: refresh, token_type_hint: "refresh_token", client_id: clientId }).toString(), signal: AbortSignal.timeout(10_000) })).ok;
  } catch { return false; }
}

/** Signs out here in any case. Says whether OpenAI confirmed it. */
export async function endPlan(userId: string) {
  const row = await planOf(userId);
  const confirmed = !row?.tokensSealed || !row.clientId || await revoke((JSON.parse(decrypt(row.tokensSealed, tokenPurpose(userId))) as Tokens).refresh, row.clientId);
  await db.update(t.chatgptPlans).set({ tokensSealed: null, expiresAt: null, attemptSealed: null, updatedAt: new Date() }).where(eq(t.chatgptPlans.userId, userId));
  return { confirmed };
}
