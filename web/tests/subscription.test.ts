import { eq, like } from "drizzle-orm";
import { afterAll, afterEach, expect, it, vi } from "vitest";
import { closeDb, db, t } from "../src/server/db";
import { alone, person } from "./helpers";

afterAll(closeDb);
afterEach(() => { vi.unstubAllGlobals(); });

/** OpenAI as far as a subscription needs it. A renewal token works once, and coming back with a used one ends the sign-in, as it does there. */
function openai() {
  const state = { approved: false, off: false, status: 200, down: false, life: 3600, valid: "refresh-1", n: 1, calls: [] as { url: string; headers: Headers; body: any }[] };
  const jwt = (claims: unknown) => `h.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.s`;
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  const tokens = () => ({ access_token: jwt({ exp: Math.floor(Date.now() / 1000) + state.life, n: state.n }), refresh_token: state.valid, id_token: jwt({ email: "sirket@ornek.test", "https://api.openai.com/auth": { chatgpt_account_id: "acc-1" } }) });
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input), raw = String(init?.body ?? "");
    const body = raw.startsWith("{") ? JSON.parse(raw) : Object.fromEntries(new URLSearchParams(raw));
    state.calls.push({ url, headers: new Headers(init?.headers), body });
    if (url.endsWith("/usercode")) return state.off ? json({}, 404) : json({ device_auth_id: "dev-1", user_code: "ABCD-1234", interval: "5" });
    if (url.endsWith("/deviceauth/token")) return state.approved ? json({ authorization_code: "code-1", code_verifier: "ver-1" }) : json({}, 403);
    if (url.endsWith("/openid-configuration")) return json({ revocation_endpoint: "https://auth.openai.com/oauth/revoke" });
    if (url.endsWith("/revoke")) return json({});
    if (url.endsWith("/oauth/token")) {
      if (state.down) return json({}, 503);
      if (body.grant_type === "refresh_token") {
        await new Promise((done) => setTimeout(done, 30));
        if (body.refresh_token !== state.valid) { state.valid = "none"; return json({ error: { code: "refresh_token_reused" } }, 401); }
        state.valid = `refresh-${++state.n}`; state.life = 3600;
      }
      return json(tokens());
    }
    if (url.includes("/codex/models")) return json({ models: [{ slug: "hidden", visibility: "hide" }, { slug: "gpt-sub", visibility: "list" }, { slug: "gpt-two", visibility: "list" }] });
    if (state.status !== 200) return json({ error: { type: "usage_limit_reached" } }, state.status);
    const looked = body.input.some((item: any) => item.type === "function_call_output");
    const item = looked ? { type: "message", id: "m", role: "assistant", status: "completed", content: [{ type: "output_text", text: "Abonelikten yanıt.", annotations: [] }] }
      : { type: "function_call", id: "fc_1", status: "completed", call_id: "c1", name: body.tools[0].name, arguments: "{}" };
    return new Response([{ type: "response.output_item.done", output_index: 0, item }, { type: "response.completed", response: { id: "r", output: [] } }].map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`).join(""), { headers: { "content-type": "text/event-stream" } });
  });
  return state;
}

it("lets the whole server ask with a ChatGPT subscription an administrator signed in to", alone(async () => {
  const [boss, ayse] = [await person("Boss"), await person("Ayse")];
  await db.update(t.users).set({ isAdmin: true }).where(eq(t.users.id, boss.id));
  const server = openai();
  const ask = () => ayse.at("POST", "/ai/ask", { turns: [{ role: "user", content: "Ne durumda?" }] });
  const row = async () => (await db.select().from(t.aiProviders).where(eq(t.aiProviders.id, id)))[0]!;
  let id = "";
  for (const [method, path] of [["POST", "/ai/signin"], ["POST", "/ai/signin/poll"], ["DELETE", `/ai/profiles/${boss.id}/signin`]] as const) expect((await ayse.go(method, `/admin${path}`, {})).status).toBe(403);
  // Saved only with a sign-in, and never offered to a single workspace.
  expect((await boss.go("POST", "/admin/ai/profiles", { name: "Abonelik", preset: "codex", model: "gpt-sub", enabled: true })).data.error.code).toBe("ai_signin");
  expect((await ayse.at("PUT", "/ai", { provider: "codex", model: "gpt-sub", apiKey: "sk-x-12345678" })).status).toBe(400);
  server.off = true;
  expect((await boss.go("POST", "/admin/ai/signin")).data.error.code).toBe("signin_off");
  server.off = false;

  const { data: login } = await boss.go("POST", "/admin/ai/signin");
  expect(login).toMatchObject({ code: "ABCD-1234", url: "https://auth.openai.com/codex/device", interval: 5 });
  const poll = (more = {}) => boss.go("POST", "/admin/ai/signin/poll", { login: login.login, name: "Abonelik", model: "gpt-unknown", ...more });
  expect((await poll()).data).toEqual({ done: false });
  expect((await boss.go("GET", "/admin/ai")).data.profiles).toEqual([]);
  server.approved = true;
  const { data: done } = await poll();
  id = done.id;
  // A model the account does not have gives way to one it has.
  expect(done).toMatchObject({ done: true, model: "gpt-sub" });
  const { data: shown } = await boss.go("GET", "/admin/ai");
  expect(shown).toMatchObject({ active: id, profiles: [{ preset: "codex", name: "Abonelik", keyHint: "sirket@ornek.test" }] });
  expect(JSON.stringify([shown, await row()])).not.toMatch(/refresh-1/);

  expect((await ask()).data).toMatchObject({ answer: "Abonelikten yanıt." });
  const last = server.calls.at(-1)!;
  expect(last.url).toBe("https://chatgpt.com/backend-api/codex/responses");
  expect(last.headers.get("chatgpt-account-id")).toBe("acc-1");
  expect(last.body).toMatchObject({ model: "gpt-sub", store: false, stream: true, input: [{ role: "user" }, { type: "function_call", call_id: "c1" }, { type: "function_call_output", call_id: "c1" }] });
  expect(last.body.input[1]).not.toHaveProperty("id");
  expect((await boss.go("POST", "/admin/ai/models", { id, preset: "codex" })).data).toEqual(["gpt-sub", "gpt-two"]);
  // Whatever address is typed, the sign-in goes to OpenAI only.
  await boss.go("POST", "/admin/ai/models", { id, preset: "codex", baseUrl: "https://elsewhere.test/v1" });
  expect(server.calls.some((item) => item.url.includes("elsewhere"))).toBe(false);

  // About to run out: many questions at once renew it once, and it lives on.
  const expire = async (seconds: number) => { server.life = seconds; await poll({ id }); };
  await expire(60);
  server.calls.length = 0;
  expect((await Promise.all([ask(), ask(), ask()])).map((item) => item.data.answer)).toEqual(Array(3).fill("Abonelikten yanıt."));
  expect(server.calls.filter((item) => item.url.endsWith("/oauth/token"))).toHaveLength(1);
  expect(server.valid).toBe("refresh-2");
  // The administrator's daily number holds for everybody, however many ask at once.
  const limit = (dailyQuestions: number | null) => boss.go("PATCH", "/admin/ai", { limit: { dailyQuestions } });
  expect((await boss.go("GET", "/admin/ai")).data).toMatchObject({ dailyQuestions: 60 });
  expect((await ayse.go("PATCH", "/admin/ai", { limit: { dailyQuestions: null } })).status).toBe(403);
  expect((await limit(0)).status).toBe(400);
  const used = async () => (await db.select().from(t.rateLimits).where(like(t.rateLimits.key, `ai-day:${ayse.id}:%`)))[0]!.count;
  const before = await used();
  await limit(before + 2);
  expect((await Promise.all([ask(), ask(), ask()])).map((item) => item.data.error?.code ?? "ok").sort()).toEqual(["ai_daily_limit", "ok", "ok"]);
  expect(await used()).toBe(before + 2);
  await limit(null);
  // Renaming it leaves the renewed sign-in alone.
  await boss.go("PATCH", `/admin/ai/profiles/${id}`, { name: "Şirket", preset: "codex", model: "gpt-two", enabled: true });
  expect(await row()).toMatchObject({ name: "Şirket", model: "gpt-two", keyHint: "sirket@ornek.test" });
  expect((await ask()).data).toMatchObject({ answer: "Abonelikten yanıt." });

  // OpenAI in trouble is no reason to sign out.
  await expire(60);
  server.down = true;
  expect((await ask()).data).toMatchObject({ answer: "Abonelikten yanıt." });
  expect((await row()).keySealed).not.toBeNull();
  server.down = false;

  server.status = 429;
  expect((await ask()).data.error.code).toBe("ai_plan_limit");
  server.status = 200;

  await expire(60);
  server.valid = "another";
  expect((await ask()).data.error.code).toBe("ai_signin");
  expect(await row()).toMatchObject({ keySealed: null, keyHint: null, name: "Şirket" });
  // Signed in again on the same connection.
  server.valid = "refresh-9"; server.life = 3600;
  expect((await poll({ id })).data).toMatchObject({ done: true, id });
  expect((await ask()).data).toMatchObject({ answer: "Abonelikten yanıt." });
  expect((await boss.go("DELETE", `/admin/ai/profiles/${id}/signin`)).data).toEqual({ confirmed: true });
  expect(server.calls.at(-1)!.body).toMatchObject({ token: "refresh-9" });
  expect((await row()).keySealed).toBeNull();
}));
