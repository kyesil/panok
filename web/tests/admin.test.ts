import { eq } from "drizzle-orm";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { db, t } from "../src/server/db";
import { fault } from "../src/server/faults";
import { renameAdmin } from "../src/server/services/admin";
import { board, call, join, person, type Person } from "./helpers";

let boss: Person, owner: Person, ayse: Person, mert: Person;
let columnId: string;

beforeAll(async () => {
  [boss, owner, ayse, mert] = [await person("Boss"), await person("Sahip"), await person("Ayse"), await person("Mert")];
  await db.update(t.users).set({ isAdmin: true }).where(eq(t.users.id, boss.id));
  await join(owner, ayse); await join(owner, mert);
  columnId = (await board(owner)).columns[0]!.id;
});
afterEach(() => vi.restoreAllMocks());

const login = (email: string, password: string) => call(null, "POST", "/auth/login", { email, password, client: "mobile" });
const inbox = async (who: Person) => (await who.go("GET", "/me/notifications")).data as { items: { type: string; actorId: string }[]; unread: number };
const newCard = async () => (await owner.at("POST", "/cards", { columnId, title: "Saha ölçümü", assigneeIds: [ayse.id, mert.id] })).data.id as string;

describe("administration", () => {
  it("hands an administrator's account a new address and password, with everything in it", async () => {
    const [old, plain] = [await person("Eski"), await person("Duz")], next = { email: `Yeni-${old.email}`, name: "Admin", password: "bambaska-parola" };
    expect(await renameAdmin(old.email, next)).toBe(false);
    await db.update(t.users).set({ isAdmin: true }).where(eq(t.users.id, old.id));
    expect(await renameAdmin(old.email, next)).toBe(true);
    expect((await old.go("GET", "/me")).status).toBe(401);
    expect((await login(old.email, "correct horse")).status).toBe(401);
    const { data } = await login(next.email, next.password), me = (await call(data.token, "GET", "/me")).data;
    expect([me.user.id, me.user.name, me.workspaces.map((w: { id: string }) => w.id)]).toEqual([old.id, "Admin", [old.ws]]);
    await expect(renameAdmin(next.email, { ...next, email: plain.email })).rejects.toThrow();
  });
  it("is closed to everyone else and to API keys", async () => {
    for (const path of ["/people", "/reports", "/stats", "/events", "/faults"]) expect((await owner.go("GET", `/admin${path}`)).status).toBe(403);
    expect((await call(null, "GET", "/admin/people")).status).toBe(401);
    expect((await owner.go("POST", "/admin/people", { name: "X", email: "x@panok.test", password: "long enough" })).status).toBe(403);
    const { data } = await boss.go("POST", "/me/keys", { name: "key", workspaceId: boss.ws, scope: "write" });
    expect((await call(data.token, "GET", "/admin/people")).status).toBe(403);
  });

  it("adds a person who can sign in at once with the password that was set", async () => {
    const email = `yeni-${Date.now()}@panok.test`;
    const made = await boss.go("POST", "/admin/people", { name: "Yeni Kişi", email: email.toUpperCase(), password: "gizli-parola", workspaceId: boss.ws, role: "admin" });
    expect(made.status).toBe(201);
    expect(made.data).toMatchObject({ name: "Yeni Kişi", email });
    expect(JSON.stringify(made.data)).not.toContain("gizli-parola");
    const { status, data } = await login(email, "gizli-parola");
    expect(status).toBe(200);
    const me = (await call(data.token, "GET", "/me")).data;
    expect(me.workspaces).toHaveLength(2);
    expect(me.user.lastWorkspaceId).toBe(boss.ws);
    expect(me.user.passwordHash).toBeUndefined();
    expect((await boss.go("POST", "/admin/people", { name: "Yine", email, password: "gizli-parola" })).data.error.code).toBe("email_taken");
    expect((await boss.go("POST", "/admin/people", { name: "Kısa", email: `k${email}`, password: "kısa" })).status).toBe(400);
    // A workspace the administrator is not in stays closed to them.
    expect((await boss.go("POST", "/admin/people", { name: "Yabancı", email: `y${email}`, password: "gizli-parola", workspaceId: owner.ws })).status).toBe(404);
    expect((await boss.go("GET", "/admin/people")).data.find((row: any) => row.email === email).workspaces).toHaveLength(2);
  });

  it("sets a new password and signs the person out everywhere", async () => {
    const guest = await person("Unutkan");
    expect((await boss.go("POST", `/admin/people/${guest.id}/password`, { password: "yepyeni-parola" })).data.email).toBe(guest.email);
    expect((await guest.go("GET", "/me")).status).toBe(401);
    expect((await login(guest.email, "correct horse")).status).toBe(401);
    expect((await login(guest.email, "yepyeni-parola")).status).toBe(200);
  });

  it("closes an account without deleting it, and opens it again", async () => {
    const guest = await person("Ayrilan");
    const { data: key } = await guest.go("POST", "/me/keys", { name: "key", workspaceId: guest.ws });
    expect((await boss.go("PATCH", `/admin/people/${guest.id}`, { disabled: true })).status).toBe(200);
    expect((await guest.go("GET", "/me")).status).toBe(401);
    expect((await call(key.token, "GET", `/w/${guest.ws}`)).status).toBe(401);
    expect((await login(guest.email, "correct horse")).data.error.code).toBe("account_disabled");
    // Someone without the password learns nothing about the account.
    expect((await login(guest.email, "wrong horse")).data.error.code).toBe("bad_credentials");
    await boss.go("PATCH", `/admin/people/${guest.id}`, { disabled: false });
    expect((await login(guest.email, "correct horse")).status).toBe(200);
  });

  it("never lets administrators change themselves, so one always remains", async () => {
    for (const patch of [{ isAdmin: false }, { disabled: true }]) expect((await boss.go("PATCH", `/admin/people/${boss.id}`, patch)).status).toBe(403);
    expect((await boss.go("DELETE", `/admin/people/${boss.id}`)).status).toBe(403);
    const second = await person("Ikinci");
    await boss.go("PATCH", `/admin/people/${second.id}`, { isAdmin: true });
    // Both at once: exactly one gets their way.
    const both = await Promise.all([boss.go("PATCH", `/admin/people/${second.id}`, { isAdmin: false }), second.go("PATCH", `/admin/people/${boss.id}`, { isAdmin: false })]);
    expect(both.filter((answer) => answer.status === 200)).toHaveLength(1);
    await db.update(t.users).set({ isAdmin: true }).where(eq(t.users.id, boss.id));
    await db.update(t.users).set({ isAdmin: false }).where(eq(t.users.id, second.id));
  });

  it("deletes an account, but not one that would leave a team without an owner", async () => {
    expect((await boss.go("DELETE", `/admin/people/${owner.id}`)).data.error.code).toBe("last_owner");
    const guest = await person("Silinen");
    expect((await boss.go("DELETE", `/admin/people/${guest.id}`)).status).toBe(200);
    expect(await db.select().from(t.workspaces).where(eq(t.workspaces.id, guest.ws))).toHaveLength(0);
  });

  it("shows numbers for thirty days and events without what people wrote", async () => {
    await owner.at("POST", `/cards/${await newCard()}/comments`, { body: "Çok gizli bir cümle" });
    const stats = (await boss.go("GET", "/admin/stats")).data;
    expect(stats.days).toHaveLength(30);
    expect(stats.days.at(-1).events).toBeGreaterThan(1);
    expect(stats.totals.people).toBeGreaterThan(3);
    const work = (await boss.go("GET", "/admin/events?kind=work")).data;
    // Other suites work in the same database at the same time.
    expect(work.find((row: any) => row.actorId === owner.id)).toMatchObject({ type: "comment.added", actor: "Sahip" });
    expect(JSON.stringify(work)).not.toContain("gizli");
    expect((await boss.go("GET", `/admin/events?kind=work&before=${work[1].id}`)).data[0].id).toBeLessThan(work[1].id);
    expect((await boss.go("GET", "/admin/events")).data.some((row: any) => row.actorId === boss.id)).toBe(true);
  });
});

describe("faults", () => {
  it("counts the same fault once and keeps no values from it", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const cause = new Error('invalid input syntax for type uuid: "kişisel"');
    for (let i = 0; i < 3; i++) fault("api", new Error("Failed query: select 1\nparams: gizli@firma.example,sır", { cause }), `GET /api/w/${owner.ws}/cards?q=sır`);
    const mine = async () => (await boss.go("GET", "/admin/faults")).data.find((row: any) => row.place === "GET /api/w/:id/cards");
    await vi.waitFor(async () => expect((await mine())?.count).toBe(3));
    const row = await mine();
    expect(JSON.stringify(row)).not.toMatch(/kişisel|gizli|sır/);
    await boss.go("DELETE", `/admin/faults/${row.id}`);
    expect(await mine()).toBeUndefined();
  });

  it("takes reports from browsers, within a limit", async () => {
    expect((await ayse.go("POST", "/me/faults", { message: "TypeError: x is undefined (ayse@firma.example)", place: "/ui/w/one" })).status).toBe(200);
    expect((await boss.go("GET", "/admin/faults")).data).toContainEqual(expect.objectContaining({ source: "web", message: "TypeError: x is undefined (…@…)" }));
    const answers = await Promise.all(Array.from({ length: 22 }, () => ayse.go("POST", "/me/faults", { message: "again", place: "/" })));
    expect(answers.some((answer) => answer.status === 429)).toBe(true);
  });
});

describe("blocking and reporting", () => {
  it("hides a blocked person's words and notifications, only for the one who blocked", async () => {
    const card = await newCard();
    await mert.at("POST", `/cards/${card}/comments`, { body: "Eski söz" }, owner.ws);
    expect((await inbox(ayse)).items.some((note) => note.actorId === mert.id)).toBe(true);
    expect((await ayse.go("PUT", `/me/blocks/${mert.id}`)).status).toBe(200);
    await mert.at("POST", `/cards/${card}/comments`, { body: `Yeni söz @[Ayşe](${ayse.id})` }, owner.ws);
    const seen = (await ayse.at("GET", `/cards/${card}`, undefined, owner.ws)).data;
    expect(seen.comments).toHaveLength(0);
    expect(seen.commentCount).toBe(0);
    expect(JSON.stringify(seen)).not.toContain("söz");
    expect(JSON.stringify((await ayse.at("GET", "/home", undefined, owner.ws)).data)).not.toContain("söz");
    const mine = await inbox(ayse);
    expect(mine.items.some((note) => note.actorId === mert.id)).toBe(false);
    expect(mine.unread).toBe(mine.items.length);
    expect(await db.select().from(t.notifications).where(eq(t.notifications.actorId, mert.id)).then((rows) => rows.filter((row) => row.userId === ayse.id && row.type === "mentioned"))).toHaveLength(0);
    expect((await owner.at("GET", `/cards/${card}`)).data.comments).toHaveLength(2);
    expect((await ayse.go("GET", "/me")).data.blocked).toEqual([{ id: mert.id, name: "Mert" }]);
    expect((await boss.go("GET", "/admin/reports")).data[0]).toMatchObject({ kind: "block", reporter: "Ayse", subject: "Mert" });

    await ayse.go("DELETE", `/me/blocks/${mert.id}`);
    expect((await ayse.at("GET", `/cards/${card}`, undefined, owner.ws)).data.comments).toHaveLength(2);
    expect((await boss.go("GET", "/admin/reports")).data.some((row: any) => row.kind === "block")).toBe(false);
  });

  it("only blocks people one works with", async () => {
    const stranger = await person("Yabanci");
    expect((await ayse.go("PUT", `/me/blocks/${stranger.id}`)).status).toBe(404);
    expect((await ayse.go("PUT", `/me/blocks/${ayse.id}`)).status).toBe(400);
  });

  it("brings a report with its words to the administrator, who can take the comment away", async () => {
    const card = await newCard();
    const { data: comment } = await mert.at("POST", `/cards/${card}/comments`, { body: "Kırıcı söz" }, owner.ws);
    const report = { kind: "comment", targetId: comment.id, reason: "rude", note: "Lütfen bakın" };
    expect((await ayse.at("POST", "/reports", report, owner.ws)).status).toBe(200);
    expect((await ayse.at("POST", "/reports", report, owner.ws)).status).toBe(200);
    expect((await mert.at("POST", "/reports", report, owner.ws)).status).toBe(400);
    expect((await boss.at("POST", "/reports", report)).status).toBe(404);
    // Changing the words afterwards does not change what was reported.
    await mert.at("PATCH", `/cards/${card}/comments/${comment.id}`, { body: "Özür dilerim" }, owner.ws);
    const open = (await boss.go("GET", "/admin/reports")).data;
    expect(open).toHaveLength(1);
    expect(open[0]).toMatchObject({ kind: "comment", reason: "rude", note: "Lütfen bakın", excerpt: "Kırıcı söz", reporter: "Ayse", subject: "Mert", present: true });
    expect((await boss.go("GET", "/me")).data.openReports).toBe(1);
    expect((await ayse.go("GET", "/me")).data.openReports).toBe(0);
    expect((await boss.go("DELETE", `/admin/reports/${open[0].id}/content`)).status).toBe(200);
    expect((await owner.at("GET", `/cards/${card}`)).data.comments).toHaveLength(0);
    expect((await boss.go("GET", "/admin/reports")).data).toHaveLength(0);
    expect((await boss.go("GET", "/admin/reports?resolved=true")).data[0]).toMatchObject({ present: false, resolver: "Boss" });
    await boss.go("PATCH", `/admin/reports/${open[0].id}`, { resolved: false });
    expect((await boss.go("GET", "/me")).data.openReports).toBe(1);
  });
});
