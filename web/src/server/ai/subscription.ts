import { eq } from "drizzle-orm";
import { presetOf } from "../../lib/ai-presets";
import { decrypt, encrypt } from "../crypto";
import { db, t } from "../db";
import { AppError, found } from "../errors";
import { fault } from "../faults";
import type { Actor } from "../services/access";
import { limit } from "../services/auth";
import { revoke } from "./chatgpt";
import { storeProfile } from "./providers";

/**
 * Experimental: a ChatGPT subscription as one of the server's connections, signed in with the device code of the
 * open-source Codex CLI. OpenAI does not document this for other apps, so it may stop working without notice.
 */
const ISSUER = "https://auth.openai.com";
const CLIENT = "app_EMoamEEZ73f0CkXaXp7hrann";
const LOGIN_MS = 15 * 60_000;
const MARGIN_MS = 5 * 60_000;
const LOGIN = "server-ai-login", TOKENS = "server-ai-signin";

type Login = { device: string; code: string; at: number };
type Tokens = { access: string; refresh: string; account: string | null; expires: number };

async function call(path: string, body: Record<string, string> | URLSearchParams) {
  const form = body instanceof URLSearchParams;
  try {
    const response = await fetch(ISSUER + path, { method: "POST", headers: { "content-type": form ? "application/x-www-form-urlencoded" : "application/json" }, body: form ? body.toString() : JSON.stringify(body), signal: AbortSignal.timeout(20_000) });
    return { status: response.status, ok: response.ok, data: await response.json().catch(() => ({})) as Record<string, any> };
  } catch { throw new AppError("ai_failed", "OpenAI could not be reached"); }
}
const refused = (status: number, data: Record<string, any>) => new AppError("ai_failed", `OpenAI: ${status} ${String(data.error?.code ?? data.error ?? "").slice(0, 100)}`.trim());

/** Not checked against a signature: these come straight from OpenAI. */
function claimsOf(token: unknown): Record<string, any> {
  try { return JSON.parse(Buffer.from(String(token).split(".")[1] ?? "", "base64url").toString("utf8")); } catch { return {}; }
}
function tokensOf(data: Record<string, any>, old?: Tokens) {
  const id = claimsOf(data.id_token), access = claimsOf(data.access_token);
  const tokens: Tokens = {
    access: String(data.access_token), refresh: data.refresh_token ?? old?.refresh ?? "",
    account: (id["https://api.openai.com/auth"] ?? access["https://api.openai.com/auth"])?.chatgpt_account_id ?? old?.account ?? null,
    expires: access.exp ? access.exp * 1000 : Date.now() + (Number(data.expires_in) || 3600) * 1000,
  };
  return { tokens, email: (id.email ?? access["https://api.openai.com/profile"]?.email ?? null) as string | null };
}
const seal = (tokens: Tokens) => encrypt(JSON.stringify(tokens), TOKENS);
const unseal = (sealed: string) => JSON.parse(decrypt(sealed, TOKENS)) as Tokens;

/** The code to type at OpenAI. `login` is what the browser hands back while it waits; only this server can read it. */
export async function startLogin(actor: Actor) {
  await limit(`ai-signin:${actor.userId}`, 20, 3600);
  const { ok, status, data } = await call("/api/accounts/deviceauth/usercode", { client_id: CLIENT });
  if (status === 404) throw new AppError("signin_off");
  const code = data.user_code ?? data.usercode;
  if (!ok || !code || !data.device_auth_id) throw refused(status, data);
  return { code: String(code), url: `${ISSUER}/codex/device`, interval: Math.max(3, Number(data.interval) || 5), login: encrypt(JSON.stringify({ device: data.device_auth_id, code, at: Date.now() } satisfies Login), LOGIN) };
}

/** Asked again and again until the code was typed. Then the connection is saved with the sign-in in it. */
export async function finishLogin(actor: Actor, input: { login: string; id?: string; name: string; model: string }) {
  let login: Login;
  try { login = JSON.parse(decrypt(input.login, LOGIN)); } catch { throw new AppError("invalid"); }
  if (Date.now() - login.at > LOGIN_MS) throw new AppError("signin_expired");
  const before = input.id ? found((await db.select().from(t.aiProviders).where(eq(t.aiProviders.id, input.id)))[0]) : undefined;
  if (before && before.preset !== "codex") throw new AppError("invalid");
  const asked = await call("/api/accounts/deviceauth/token", { device_auth_id: login.device, user_code: login.code });
  if (asked.status === 403 || asked.status === 404) return { done: false as const };
  if (!asked.ok) throw refused(asked.status, asked.data);
  const { ok, status, data } = await call("/oauth/token", new URLSearchParams({ grant_type: "authorization_code", client_id: CLIENT, code: String(asked.data.authorization_code), code_verifier: String(asked.data.code_verifier), redirect_uri: `${ISSUER}/deviceauth/callback` }));
  if (!ok || !data.access_token || !data.refresh_token) throw refused(status, data);
  const { tokens, email } = tokensOf(data);
  // One this account has, from the start.
  const models = await modelsWith(tokens).catch((): string[] => []);
  const model = !models.length || models.includes(input.model) ? input.model : models[0]!;
  const { id } = await storeProfile(actor, before?.id ?? null, { name: before?.name ?? input.name, preset: "codex", baseUrl: null, model, contextTokens: before?.contextTokens ?? null, enabled: before?.enabled ?? true, keySealed: seal(tokens), keyHint: email ?? "ChatGPT" });
  return { done: true as const, id, model };
}

/** A sign-in that still works. One renewal at a time, read anew after the wait: OpenAI ends a sign-in whose used-up token comes back. */
export async function signedIn(id: string) {
  const got = await db.transaction(async (tx) => {
    const [row] = await tx.select().from(t.aiProviders).where(eq(t.aiProviders.id, id)).for("update");
    if (!row?.keySealed) return { error: new AppError("ai_signin") };
    const old = unseal(row.keySealed), left = old.expires - Date.now();
    if (left > MARGIN_MS) return { tokens: old };
    const answer = await call("/oauth/token", { client_id: CLIENT, grant_type: "refresh_token", refresh_token: old.refresh }).catch((error: AppError) => ({ error }));
    if (!("error" in answer) && answer.ok && answer.data.access_token) {
      const { tokens } = tokensOf(answer.data, old);
      await tx.update(t.aiProviders).set({ keySealed: seal(tokens) }).where(eq(t.aiProviders.id, id));
      return { tokens };
    }
    const code = "error" in answer ? "" : String(answer.data.error?.code ?? answer.data.error ?? "");
    const over = !("error" in answer) && (answer.status === 401 || /^(invalid_grant|token_expired|refresh_token_\w+)$/.test(code));
    if (over) {
      await tx.update(t.aiProviders).set({ keySealed: null, keyHint: null }).where(eq(t.aiProviders.id, id));
      return { error: new AppError("ai_signin"), over: code || "401" };
    }
    // A passing trouble at OpenAI does not matter while the token still holds.
    return left > 0 ? { tokens: old } : { error: "error" in answer ? answer.error : refused(answer.status, answer.data) };
  });
  // Handed back rather than thrown, so that signing out is kept.
  if ("over" in got) fault("ai", new Error(`The ChatGPT subscription was signed out by OpenAI: ${got.over}`));
  if ("error" in got) throw got.error;
  return { apiKey: got.tokens.access, account: got.tokens.account };
}

async function modelsWith({ access, account }: Pick<Tokens, "access" | "account">) {
  const response = await fetch(`${presetOf("codex")!.url}/models?client_version=1.0.0`, { headers: { authorization: `Bearer ${access}`, ...headersFor(account) }, signal: AbortSignal.timeout(20_000) }).catch(() => null);
  if (!response?.ok) throw codexError(null, response?.status) ?? new AppError("ai_failed", `OpenAI: ${response?.status ?? "no answer"}`);
  const { models = [] } = await response.json() as { models?: { slug: string; visibility?: string }[] };
  return models.filter((model) => model.slug && (model.visibility ?? "list") === "list").map((model) => model.slug);
}
export const codexModels = (link: { apiKey: string; account?: string | null }) => modelsWith({ access: link.apiKey, account: link.account ?? null });
export const headersFor = (account: string | null | undefined) => ({ originator: "panok", "OpenAI-Beta": "responses=experimental", ...(account ? { "chatgpt-account-id": account } : {}) });

/** What the subscription's server says, in our words. */
export function codexError(code: string | null | undefined, status?: number) {
  if (status === 429 || code === "usage_limit_reached" || code === "rate_limit_exceeded") return new AppError("ai_plan_limit");
  return status === 401 ? new AppError("ai_signin") : null;
}

/** Says whether OpenAI confirmed it. Here it is forgotten in any case. */
export const forget = (keySealed: string | null) => (keySealed ? revoke(unseal(keySealed).refresh, CLIENT) : Promise.resolve(true));
export async function endLogin(actor: Actor, id: string) {
  const row = found((await db.select().from(t.aiProviders).where(eq(t.aiProviders.id, id)))[0]);
  if (row.preset !== "codex") throw new AppError("invalid");
  await storeProfile(actor, id, { ...row, keySealed: null, keyHint: null });
  return { confirmed: await forget(row.keySealed) };
}
