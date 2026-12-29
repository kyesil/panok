import { eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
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
