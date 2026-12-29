import { eq } from "drizzle-orm";
import { afterAll, describe, expect, it, vi } from "vitest";
import { DEFAULT_AI_RULES } from "../src/lib/ai-rules";
import { closeDb, db, t } from "../src/server/db";
import { call, join, person } from "./helpers";

afterAll(closeDb);

describe("accounts", () => {
  it("starts everyone with a workspace, a board and the five columns", async () => {
    const ayse = await person("Ayse");
    const { data } = await ayse.at("GET", "");
    expect(data.role).toBe("owner");
    expect(data.boards[0].columns.map((c: any) => [c.name, c.kind])).toEqual([["Plan", "normal"], ["Bekliyor", "normal"], ["Yapılıyor", "normal"], ["Bitti", "done"], ["İptal", "cancelled"]]);
  });
  it("signs in, refuses a wrong password alike for known and unknown addresses, and signs out", async () => {
    const ayse = await person("Ayse");
    for (const email of [ayse.email, "nobody@panok.test"]) {
      const bad = await call(null, "POST", "/auth/login", { email, password: "wrong wrong" });
      expect([bad.status, bad.data.error.code]).toEqual([401, "bad_credentials"]);
    }
    const good = await call(null, "POST", "/auth/login", { email: ayse.email.toUpperCase(), password: "correct horse", client: "mobile" });
    expect((await call(good.data.token, "GET", "/me")).data.user.email).toBe(ayse.email);
    await call(good.data.token, "POST", "/me/logout");
    expect((await call(good.data.token, "GET", "/me")).status).toBe(401);
  });
  it("limits password guessing", async () => {
    const ayse = await person("Ayse");
    const codes = [];
    for (let i = 0; i < 12; i++) codes.push((await call(null, "POST", "/auth/login", { email: ayse.email, password: "nope nope" }, { "x-forwarded-for": "9.9.9.9" })).status);
    expect(codes.slice(0, 10).every((code) => code === 401)).toBe(true);
    expect(codes.at(-1)).toBe(429);
  });
  it("is closed to sign-up and refuses cookie writes from another site", async () => {
    expect((await call(null, "POST", "/auth/signup", { email: "x@panok.test", name: "X", password: "12345678" })).status).toBe(403);
    const ayse = await person("Ayse");
    const cookie = { cookie: `panok_session=${ayse.token}` };
    expect((await call(null, "PATCH", "/me", { name: "Evil" }, { ...cookie, origin: "https://evil.example" })).status).toBe(403);
    expect((await call(null, "PATCH", "/me", { name: "Evil" }, cookie)).status).toBe(403);
    expect((await call(null, "PATCH", "/me", { name: "Ayşe" }, { ...cookie, origin: "http://localhost:4321" })).status).toBe(200);
  });
  it("remembers preferences one key at a time", async () => {
    const ayse = await person("Ayse");
    await Promise.all([ayse.go("PATCH", "/me", { prefs: { posture: "follower" } }), ayse.go("PATCH", "/me", { prefs: { "view:1": "list" } })]);
    await ayse.go("PATCH", "/me", { prefs: { theme: "dark" } });
    await ayse.go("PATCH", "/me", { prefs: { theme: null } });
    expect((await ayse.go("GET", "/me")).data.user.prefs).toEqual({ posture: "follower", "view:1": "list" });
  });
});

describe("invitations and roles", () => {
  it("creates an account from an invitation exactly once", async () => {
    const ayse = await person("Ayse");
    const { data } = await ayse.at("POST", "/invites", { email: "Yeni.Kisi@panok.test" });
    const path = `/invites/${data.url.split("/").pop()}`;
    expect((await call(null, "GET", path)).data).toMatchObject({ email: "yeni.kisi@panok.test", hasAccount: false });
    const account = { account: { name: "Yeni", password: "12345678" }, client: "mobile" };
    const first = await call(null, "POST", path, account);
    expect(first.data.workspaceId).toBe(ayse.ws);
    expect((await call(first.data.token, "GET", "/me")).data.workspaces).toHaveLength(2);
    expect((await call(null, "POST", path, account)).data.error.code).toBe("invite_invalid");
  });
  it("does not let a stranger use someone else's invitation", async () => {
    const [ayse, mehmet, veli] = [await person("Ayse"), await person("Mehmet"), await person("Veli")];
    const { data } = await ayse.at("POST", "/invites", { email: mehmet.email });
    expect((await veli.go("POST", `/invites/${data.url.split("/").pop()}`, {})).status).toBe(401);
    expect((await mehmet.go("POST", `/invites/${data.url.split("/").pop()}`, {})).status).toBe(200);
  });
  it("keeps member rights small and the last owner in place", async () => {
    const [ayse, mehmet] = [await person("Ayse"), await person("Mehmet")];
    await join(ayse, mehmet);
    expect((await mehmet.at("POST", "/invites", { email: "q@panok.test" }, ayse.ws)).status).toBe(403);
    expect((await mehmet.at("DELETE", `/members/${ayse.id}`, undefined, ayse.ws)).status).toBe(403);
    expect((await mehmet.at("PATCH", "", { name: "Mine" }, ayse.ws)).status).toBe(403);
    expect((await ayse.at("DELETE", `/members/${ayse.id}`)).data.error.code).toBe("last_owner");
    expect((await mehmet.at("DELETE", `/members/${mehmet.id}`, undefined, ayse.ws)).status).toBe(200);
    expect((await mehmet.at("GET", "", undefined, ayse.ws)).status).toBe(404);
  });
});

describe("AI settings", () => {
  it("keeps the key sealed and answers clearly when nothing is set up", async () => {
    const [ayse, mehmet] = [await person("Ayse"), await person("Mehmet")];
    await join(ayse, mehmet);
    expect((await ayse.at("POST", "/ai/ask", { turns: [{ role: "user", content: "?" }] })).data.error.code).toBe("ai_not_configured");
    expect((await mehmet.at("PUT", "/ai", { provider: "openai", model: "m", apiKey: "sk-secret-1234" }, ayse.ws)).status).toBe(403);
    await ayse.at("PUT", "/ai", { provider: "openai", model: "m", apiKey: "sk-secret-1234" });
    expect((await ayse.at("GET", "/ai")).data).toEqual({ provider: "openai", model: "m", keyHint: "1234" });
    const [row] = await db.select().from(t.aiSettings).where(eq(t.aiSettings.workspaceId, ayse.ws));
    expect(row.keySealed).not.toContain("secret");
  });
});

// Kept in this file on purpose: the setting is one for the whole server, and the test above needs it to be off.
describe("the assistant for the whole server", () => {
  const ask = (who: Awaited<ReturnType<typeof person>>) => who.at("POST", "/ai/ask", { turns: [{ role: "user", content: "Ne durumda?" }] });
  /** Stands in for the providers, and keeps what each was sent. */
  const listen = () => {
    const seen: { url: string; key: string | null; body: any }[] = [];
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input instanceof Request ? input.url : input), headers = new Headers(init?.headers);
      seen.push({ url, key: headers.get("authorization") ?? headers.get("x-api-key"), body: init?.body ? JSON.parse(String(init.body)) : null });
      const answer = url.endsWith("/responses") ? { id: "r", object: "response", status: "completed", error: null, model: "m", output: [{ type: "message", id: "m1", role: "assistant", status: "completed", content: [{ type: "output_text", text: "Tamam.", annotations: [] }] }] }
        : url.includes("/models") ? { object: "list", data: [{ id: "gpt-x", type: "model", object: "model" }], has_more: false }
        : url.includes("anthropic") ? { id: "m", type: "message", role: "assistant", model: "m", stop_reason: "end_turn", stop_sequence: null, content: [{ type: "text", text: "Tamam." }], usage: { input_tokens: 1, output_tokens: 1 } }
        : { id: "c", object: "chat.completion", created: 0, model: "m", choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content: "Tamam." } }] };
      return new Response(JSON.stringify(answer), { status: 200, headers: { "content-type": "application/json" } });
    });
    return seen;
  };

  it("takes keys and rules from an administrator, and serves every workspace without a key of its own", async () => {
    const [boss, ayse] = [await person("Boss"), await person("Ayse")];
    await db.update(t.users).set({ isAdmin: true }).where(eq(t.users.id, boss.id));
    const seen = listen();
    const gpt = { name: "OpenAI", preset: "openai", model: "gpt-x", enabled: true }, claude = { name: "Claude", preset: "anthropic", model: "claude-opus-5-6", enabled: true };
    try {
      for (const [method, path, body] of [["GET", "/ai"], ["PATCH", "/ai", { rules: "x" }], ["POST", "/ai/profiles", { ...gpt, apiKey: "sk-x-12345678" }], ["DELETE", `/ai/profiles/${boss.id}`], ["POST", "/ai/models", { preset: "openai", apiKey: "sk-x-12345678" }], ["POST", "/ai/scan", {}]] as const) expect((await ayse.go(method, `/admin${path}`, body)).status).toBe(403);
      expect((await boss.go("GET", "/admin/ai")).data).toEqual({ active: null, profiles: [], rules: null });
      expect((await boss.go("PATCH", "/admin/ai", { active: boss.id })).status).toBe(400);
      expect((await boss.go("POST", "/admin/ai/profiles", gpt)).status).toBe(400);

      // The first key is in use at once; a second one waits to be chosen.
      const { data: first } = await boss.go("POST", "/admin/ai/profiles", { ...gpt, apiKey: "sk-server-openai-1111" });
      const { data: second } = await boss.go("POST", "/admin/ai/profiles", { ...claude, apiKey: "sk-server-claude-2222" });
      const { data } = await boss.go("GET", "/admin/ai");
      expect(data).toMatchObject({ active: first.id, profiles: [{ preset: "openai", model: "gpt-x", keyHint: "1111" }, { preset: "anthropic", keyHint: "2222" }] });
      expect(JSON.stringify(data)).not.toContain("sk-server");
      expect(JSON.stringify(await db.select().from(t.aiProviders))).not.toContain("sk-server");

      expect((await ayse.at("GET", "")).data.ai).toEqual({ provider: "openai", model: "gpt-x", shared: true, active: first.id, choices: [{ id: first.id, name: "OpenAI", model: "gpt-x" }, { id: second.id, name: "Claude", model: "claude-opus-5-6" }], plan: null });
      expect((await ask(ayse)).data).toMatchObject({ answer: "Tamam." });
      expect(seen.at(-1)).toMatchObject({ url: expect.stringContaining("api.openai.com"), key: "Bearer sk-server-openai-1111" });
      expect(JSON.stringify(seen.at(-1)!.body)).toContain(JSON.stringify(DEFAULT_AI_RULES.tr).slice(1, -1));

      // The saved key is used to ask for models without being typed again.
      expect((await boss.go("POST", "/admin/ai/models", { id: first.id, preset: "openai" })).data).toEqual(["gpt-x"]);
      expect(seen.at(-1)!.key).toBe("Bearer sk-server-openai-1111");
      // But only at the address it was given for.
      const before = seen.length;
      expect((await boss.go("POST", "/admin/ai/models", { id: first.id, preset: "openai", baseUrl: "https://elsewhere.test/v1" })).status).toBe(400);
      expect((await boss.go("PATCH", `/admin/ai/profiles/${first.id}`, { ...gpt, baseUrl: "https://elsewhere.test/v1" })).status).toBe(400);
      expect((await boss.go("POST", "/admin/ai/models", { preset: "custom", baseUrl: "http://169.254.169.254/v1" })).status).toBe(400);
      expect(seen.length).toBe(before);

      // Anyone may choose another open profile for a question, but not one that is off.
      const choose = (provider: string) => ayse.at("POST", "/ai/ask", { provider, turns: [{ role: "user", content: "?" }] });
      expect((await choose(second.id)).status).toBe(200);
      expect(seen.at(-1)!.url).toContain("api.anthropic.com");
      await boss.go("PATCH", `/admin/ai/profiles/${second.id}`, { ...claude, enabled: false });
      expect((await choose(second.id)).status).not.toBe(200);
      expect((await ayse.at("GET", "")).data.ai.choices).toHaveLength(1);
      await boss.go("PATCH", `/admin/ai/profiles/${second.id}`, claude);

      await boss.go("PATCH", "/admin/ai", { active: second.id, rules: "- Her yanıtı tek cümleyle ver." });
      await ask(ayse);
      const system = JSON.stringify(seen.at(-1)!.body.system);
      expect(seen.at(-1)!.url).toContain("api.anthropic.com");
      expect(system).toContain("Her yanıtı tek cümleyle ver.");
      expect(system).not.toContain("Yanıta sonuçla başla");

      // A workspace's own key goes first, the rules still hold.
      await ayse.at("PUT", "/ai", { provider: "openai", model: "own", apiKey: "sk-own-3333-3333" });
      expect((await ayse.at("GET", "")).data.ai).toMatchObject({ provider: "openai", model: "own", shared: false });
      await ask(ayse);
      expect(seen.at(-1)).toMatchObject({ key: "Bearer sk-own-3333-3333", body: { model: "own" } });
      expect(JSON.stringify(seen.at(-1)!.body)).toContain("Her yanıtı tek cümleyle ver.");
      await ayse.at("DELETE", "/ai");

      await boss.go("PATCH", "/admin/ai", { rules: null });
      expect((await boss.go("GET", "/admin/ai")).data.rules).toBeNull();
      // With the key in use deleted, nothing is left to ask, and the other key is not put to use unasked.
      await boss.go("DELETE", `/admin/ai/profiles/${second.id}`);
      expect((await boss.go("GET", "/admin/ai")).data).toMatchObject({ active: null, profiles: [{ preset: "openai" }] });
      expect((await ask(ayse)).data.error.code).toBe("ai_not_configured");
      expect((await ayse.at("GET", "")).data.ai).toBeNull();
      const events = (await boss.go("GET", "/admin/events?kind=account")).data as { type: string; actorId: string }[];
      expect(events.filter((item) => item.actorId === boss.id).map((item) => item.type)).toEqual(expect.arrayContaining(["ai.changed", "ai.rules"]));
    } finally {
      vi.unstubAllGlobals();
      await db.delete(t.serverAi); await db.delete(t.aiProviders);
    }
  });
});
