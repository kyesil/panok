import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { eq, like } from "drizzle-orm";
import { afterAll, afterEach, expect, it, vi } from "vitest";
import { foundBefore, rememberSearch, searchedWords } from "../src/ui/parts/recent";
import { tidyUrl, presetOf } from "../src/lib/ai-presets";
import { describeOnCard } from "../src/lib/describe";
import { closeDb, db, t } from "../src/server/db";
import { alone, board, person } from "./helpers";

afterAll(closeDb);
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

/** OpenAI as far as a plan needs it: signing in, renewing, naming models, answering. */
function openai() {
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const state = { nonce: "", challenge: "", email: "ayse@ornek.test", sub: "user-1", limit: false, ended: false, calls: [] as { url: string; auth: string | null; body: string }[] };
  const idToken = () => { const data = `${part({ alg: "RS256", kid: "k" })}.${part({ iss: "https://auth.openai.com", aud: "app_1", sub: state.sub, email: state.email, nonce: state.nonce, exp: Date.now() / 1000 + 600 })}`; return `${data}.${sign("RSA-SHA256", Buffer.from(data), privateKey).toString("base64url")}`; };
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  let renewed = 0;
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input), body = String(init?.body ?? "");
    state.calls.push({ url, auth: new Headers(init?.headers).get("authorization"), body });
    if (url.endsWith("/jwks.json")) return json({ keys: [{ ...publicKey.export({ format: "jwk" }), kid: "k" }] });
    if (url.endsWith("/openid-configuration")) return json({ revocation_endpoint: "https://auth.openai.com/revoke" });
    if (url.endsWith("/revoke")) return json({});
    if (url.endsWith("/oauth/token")) {
      const form = new URLSearchParams(body);
      if (form.get("grant_type") === "refresh_token") return state.ended ? json({ error: "invalid_grant" }, 400) : json({ access_token: `access-${++renewed + 1}`, refresh_token: `refresh-${renewed + 1}`, expires_in: 3600 });
      expect(createHash("sha256").update(form.get("code_verifier")!).digest("base64url")).toBe(state.challenge);
      return json({ access_token: "access-1", refresh_token: "refresh-1", id_token: idToken(), expires_in: 3600, scope: "openid chatgpt.tokens.use.direct" });
    }
    if (url.endsWith("/models")) return json({ models: [{ slug: "hidden", visibility: "hide" }, { slug: "gpt-plan", display_name: "GPT Plan", visibility: "list" }] });
    if (state.limit) return json({ error: { code: "subscription_sharing_usage_limit_exceeded", message: "limit" } }, 429);
    const output = [{ type: "message", id: "m", role: "assistant", status: "completed", content: [{ type: "output_text", text: "Plandan yanıt.", annotations: [] }] }];
    return new Response([{ type: "response.output_item.done", output_index: 0, item: output[0] }, { type: "response.completed", response: { id: "r", output: [] } }].map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`).join(""), { headers: { "content-type": "text/event-stream" } });
  });
  return state;
}

it("answers with the asker's own ChatGPT plan, and with nobody else's", alone(async () => {
  const [ayse, mehmet] = [await person("Ayse"), await person("Mehmet")];
  const server = openai();
  const ask = (who: typeof ayse) => who.at("POST", "/ai/ask", { turns: [{ role: "user", content: "Ne durumda?" }] });
  expect((await ayse.go("GET", "/me/chatgpt")).data).toEqual({ open: true, returns: true, signedIn: false, email: null, model: null });
  const start = async () => {
    const url = new URL((await ayse.go("POST", "/me/chatgpt/start")).data.url);
    server.nonce = url.searchParams.get("nonce")!; server.challenge = url.searchParams.get("code_challenge")!;
    return url.searchParams;
  };
  const first = await start();
  expect([first.get("client_id"), first.get("redirect_uri")]).toEqual(["dynamic_agent_client", "http://127.0.0.1:4321/auth/callback"]);
  expect((await ayse.go("POST", "/me/chatgpt/finish", { address: "?code=c&state=wrong&client_id=app_1" })).data.error.code).toBe("invalid");
  const done = await ayse.go("POST", "/me/chatgpt/finish", { address: `?code=c&state=${first.get("state")}&client_id=app_1` });
  expect(done.data).toMatchObject({ signedIn: true, email: "ayse@ornek.test", model: "gpt-plan", first: true });
  expect(JSON.stringify(await db.select().from(t.chatgptPlans))).not.toMatch(/access-1|refresh-1/);
  // The same address does not work a second time.
  expect((await ayse.go("POST", "/me/chatgpt/finish", { address: `?code=c&state=${first.get("state")}&client_id=app_1` })).data.error.code).toBe("plan_signin");

  expect((await ayse.at("GET", "")).data.ai).toMatchObject({ plan: { model: "gpt-plan" } });
  expect((await ask(ayse)).data).toMatchObject({ answer: "Plandan yanıt." });
  expect(server.calls.at(-1)).toMatchObject({ url: "https://api.openai.com/v1/responses", auth: "Bearer access-1" });
  expect(JSON.parse(server.calls.at(-1)!.body)).toMatchObject({ model: "gpt-plan", store: false, stream: true });
  expect((await ask(mehmet)).data.error.code).toBe("ai_not_configured");

  // Renewed once for several questions at the same time.
  await db.update(t.chatgptPlans).set({ expiresAt: new Date() }).where(eq(t.chatgptPlans.userId, ayse.id));
  server.calls.length = 0;
  await Promise.all([ask(ayse), ask(ayse)]);
  expect(server.calls.filter((item) => item.url.endsWith("/oauth/token"))).toHaveLength(1);
  expect(server.calls.at(-1)!.auth).toBe("Bearer access-2");

  // The administrator's daily number is for what the server pays. OpenAI limits a person's own plan.
  const boss = await person("Boss");
  await db.update(t.users).set({ isAdmin: true }).where(eq(t.users.id, boss.id));
  await boss.go("PATCH", "/admin/ai", { limit: { dailyQuestions: 1 } });
  for (let i = 0; i < 2; i++) expect((await ask(ayse)).data).toMatchObject({ answer: "Plandan yanıt." });
  expect(await db.select().from(t.rateLimits).where(like(t.rateLimits.key, `ai-day:${ayse.id}:%`))).toEqual([]);

  server.limit = true;
  expect((await ask(ayse)).data.error.code).toBe("plan_limit");
  server.limit = false;

  // Another account does not slip in under the first one's name.
  const second = await start();
  expect(second.get("client_id")).toBe("app_1");
  server.sub = "user-2";
  expect((await ayse.go("POST", "/me/chatgpt/finish", { address: `http://127.0.0.1:4321/auth/callback?code=c&state=${second.get("state")}` })).data.error.code).toBe("plan_other");

  await db.update(t.chatgptPlans).set({ expiresAt: new Date() }).where(eq(t.chatgptPlans.userId, ayse.id));
  server.ended = true;
  expect((await ask(ayse)).data.error.code).toBe("plan_signin");
  expect((await ayse.go("GET", "/me/chatgpt")).data.signedIn).toBe(false);
}));

it("opens a ChatGPT plan only to the accounts the server names", alone(async () => {
  const [ayse, mehmet] = [await person("Ayse"), await person("Mehmet")];
  vi.stubEnv("APP_URL", "https://panok.ornek.example");
  const seen = async (who: typeof ayse) => [(await who.go("GET", "/me")).data.server.chatgpt, (await who.go("GET", "/me/chatgpt")).data.open, (await who.go("POST", "/me/chatgpt/start")).status];
  expect(await seen(ayse)).toEqual([false, false, 403]);
  vi.stubEnv("CHATGPT_PLAN", `baska@ornek.example, ${ayse.email.toUpperCase()}`);
  expect(await seen(ayse)).toEqual([true, true, 200]);
  expect(await seen(mehmet)).toEqual([false, false, 403]);
  expect(new URL((await ayse.go("POST", "/me/chatgpt/start")).data.url).searchParams.get("redirect_uri")).toBe("http://127.0.0.1:1455/auth/callback");
  // Taken off the list, an earlier sign-in is no longer used.
  await db.update(t.chatgptPlans).set({ tokensSealed: "x", model: "gpt-plan" }).where(eq(t.chatgptPlans.userId, ayse.id));
  expect((await ayse.at("GET", "")).data.ai).toMatchObject({ plan: { model: "gpt-plan" } });
  vi.stubEnv("CHATGPT_PLAN", "baska@ornek.example");
  expect((await ayse.at("GET", "")).data.ai).toBeNull();
  expect((await ayse.at("POST", "/ai/ask", { turns: [{ role: "user", content: "?" }] })).data.error.code).toBe("ai_not_configured");
}));

it("tidies a typed address and leaves the usual one alone", () => {
  const ollama = presetOf("ollama")!, custom = presetOf("custom")!;
  expect(tidyUrl(ollama, "")).toBeNull();
  expect(tidyUrl(custom, "192.168.1.5:8000")).toBe("http://192.168.1.5:8000/v1");
  expect(tidyUrl(custom, "https://ai.ornek.example/v1/")).toBe("https://ai.ornek.example/v1");
});

it("names the card inside the sentence", () => {
  const line = (locale: "tr" | "en", type: string, data = {}) => { const [before, after] = describeOnCard(locale, type, data); return ["Admin", before, "X", after].filter(Boolean).join(" "); };
  expect(line("tr", "card.created")).toBe("Admin X kartını oluşturdu");
  expect(line("en", "card.created")).toBe("Admin created X");
  expect(line("en", "card.assigned", { names: ["Ali"] })).toBe("Admin assigned Ali to X");
});

it("lists what is finished at home, the latest first, and says a comment once", async () => {
  const ayse = await person("Ayse");
  const { columns } = await board(ayse);
  const done = columns.find((column: { kind: string }) => column.kind === "done")!;
  const made = [];
  for (const title of ["Önce biten", "Sonra biten", "Açık"]) made.push((await ayse.at("POST", "/cards", { columnId: columns[0].id, title })).data.id as string);
  for (const id of made.slice(0, 2)) expect((await ayse.at("POST", `/cards/${id}/move`, { columnId: done.id, beforeId: null })).status).toBe(200);
  const { data: home } = await ayse.at("GET", "/home");
  expect(home.done.map((card: { title: string }) => card.title)).toEqual(["Sonra biten", "Önce biten"]);
  expect(home).toMatchObject({ doneTotal: 2, openTotal: 1, open: [{ id: made[2] }] });
  // The words sent along with a new status keep their id, so a second try adds nothing.
  const note = { id: crypto.randomUUID(), body: "Teslim edildi" };
  for (let i = 0; i < 2; i++) expect((await ayse.at("POST", `/cards/${made[0]}/comments`, note)).status).toBe(201);
  expect((await ayse.at("GET", `/cards/${made[0]}`)).data.comments).toHaveLength(1);
});

it("keeps contacts without an institution, and says on a card's face what it is about", async () => {
  const [ayse, veli] = [await person("Ayse"), await person("Veli")];
  const { columns } = await board(ayse);
  const { data: contact } = await ayse.at("POST", "/contacts", { name: "Hasan Usta", phone: "0532" });
  const { data: card } = await ayse.at("POST", "/cards", { columnId: columns[0].id, title: "Ara", contactId: contact.id, description: "**Kuyu** [haritası](https://ornek.example) hazır\n\n- pompa" });
  const { data: home } = await ayse.at("GET", "/home");
  expect(home).toMatchObject({ openTotal: 1, open: [{ id: card.id, contactId: contact.id, excerpt: expect.stringContaining("Kuyu haritası hazır") }], assigned: [] });
  const { data: other } = await veli.at("POST", "/contacts", { name: "Yabancı" });
  expect((await ayse.at("PATCH", `/cards/${card.id}`, { contactId: other.id })).status).toBe(404);
  // Given to an institution later on.
  const { data: org } = await ayse.at("POST", "/organizations", { name: "Ahlatçı" });
  expect((await ayse.at("PATCH", `/contacts/${contact.id}`, { name: "Hasan Usta", organizationId: org.id })).status).toBe(200);
  expect((await ayse.at("GET", "")).data.contacts).toMatchObject([{ id: contact.id, organizationId: org.id }]);
});

it("remembers the last searches and what was opened from them", () => {
  const ws = "w1", card = (id: string) => ({ kind: "card" as const, id });
  let prefs = {};
  const search = (text: string, id: string) => { prefs = { ...prefs, ...rememberSearch(prefs, ws, text, card(id)) }; };
  search(" Kaymakamlık ", "a"); search("yol", "b"); search("kaymakamlık", "a"); search("", "c"); search("x", "d");
  expect(searchedWords(prefs, ws)).toEqual(["kaymakamlık", "yol"]);
  expect(foundBefore(prefs, ws).map((item) => item.id)).toEqual(["d", "c", "a", "b"]);
  expect(searchedWords(prefs, "another")).toEqual([]);
  for (let n = 0; n < 40; n++) search(`iş ${n}`, `id${n}`);
  expect([searchedWords(prefs, ws).length, foundBefore(prefs, ws).length]).toEqual([10, 15]);
});
