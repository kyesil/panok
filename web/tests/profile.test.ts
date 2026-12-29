import { and, eq } from "drizzle-orm";
import { afterAll, expect, it } from "vitest";
import { deviceName } from "../src/lib/describe";
import { closeDb, db, t } from "../src/server/db";
import { board, call, join, person, type Person } from "./helpers";

afterAll(closeDb);
const DAY = 86_400_000;
const PHONE = "Panok/1.0.2 (Samsung SM-G991B; Android 15)";
const EDGE = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36 Edg/143.0.0.0";
const signIn = async (who: Person, client: "web" | "mobile", agent: string) => {
  const { data, headers } = await call(null, "POST", "/auth/login", { email: who.email, password: "correct horse", client }, { "user-agent": agent });
  return { token: data.token as string | undefined, cookie: headers.get("set-cookie") };
};
type Listed = { items: { id: string; client: string; device: string | null; current: boolean; expiresAt: string | null }[]; mobileDays: number | null };
const devices = async (who: Person) => (await who.go("GET", "/me/sessions")).data as Listed;
const daysLeft = (value: string | null) => value && Math.round((new Date(value).getTime() - Date.now()) / DAY);

it("names a device from what it says about itself", () => {
  expect(deviceName(PHONE)).toBe("Samsung SM-G991B · Android 15");
  expect(deviceName(EDGE)).toBe("Edge · Windows");
  expect(deviceName("Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1")).toBe("Safari · iPhone");
  expect(deviceName("Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0")).toBe("Firefox · Linux");
  expect(deviceName("Dart/3.14 (dart:io)")).toBeNull();
  expect(deviceName(null)).toBeNull();
});

it("shows someone their own devices and signs one out, with its notifications", async () => {
  const ayse = await person("Ayse"), mert = await person("Mert");
  const phone = await signIn(ayse, "mobile", PHONE);
  await signIn(ayse, "web", EDGE);
  expect((await call(phone.token!, "POST", "/me/devices", { token: `push-${ayse.id}`, platform: "android", locale: "tr" })).status).toBe(200);
  const { items } = await devices(ayse);
  expect(items).toHaveLength(3);
  expect(items[0]!.current).toBe(true);
  expect(items.map((item) => item.device)).toEqual(expect.arrayContaining(["Samsung SM-G991B · Android 15", "Edge · Windows"]));
  expect(JSON.stringify(items)).not.toMatch(/token|hash/i);

  const target = items.find((item) => item.device?.startsWith("Samsung"))!;
  // Nobody else can end it.
  expect((await mert.go("DELETE", `/me/sessions/${target.id}`)).status).toBe(404);
  expect((await ayse.go("DELETE", `/me/sessions/${target.id}`)).status).toBe(200);
  expect((await call(phone.token!, "GET", "/me")).status).toBe(401);
  expect(await db.select().from(t.devices).where(eq(t.devices.userId, ayse.id))).toHaveLength(0);

  expect((await ayse.go("DELETE", "/me/sessions")).status).toBe(200);
  expect((await devices(ayse)).items).toMatchObject([{ current: true }]);
  expect((await mert.go("GET", "/me")).status).toBe(200);
});

it("keeps phones signed in for as long as their owner chose, without an end too", async () => {
  const ayse = await person("Ayse");
  await signIn(ayse, "web", EDGE);
  const left = async () => { const { items, mobileDays } = await devices(ayse); return [mobileDays, daysLeft(items.find((item) => item.client === "mobile")!.expiresAt), daysLeft(items.find((item) => item.client === "web")!.expiresAt)]; };
  expect(await left()).toEqual([180, 180, 30]);
  expect((await ayse.go("PATCH", "/me/sessions", { mobileDays: 7 })).status).toBe(200);
  expect(await left()).toEqual([7, 7, 30]);
  expect((await ayse.go("PATCH", "/me/sessions", { mobileDays: null })).status).toBe(200);
  expect(await left()).toEqual([null, null, 30]);

  // Still good after years, and using it does not give it an end.
  const mine = and(eq(t.sessions.userId, ayse.id), eq(t.sessions.client, "mobile"));
  await db.update(t.sessions).set({ lastUsedAt: new Date(Date.now() - 2000 * DAY) }).where(mine);
  expect((await ayse.go("GET", "/me")).status).toBe(200);
  const [session] = await db.select().from(t.sessions).where(mine);
  expect(session!.expiresAt).toBeNull();
  expect(Date.now() - session!.lastUsedAt.getTime()).toBeLessThan(DAY);
  // A new sign-in follows the same choice.
  await signIn(ayse, "mobile", PHONE);
  expect((await devices(ayse)).items.filter((item) => item.client === "mobile").every((item) => item.expiresAt === null)).toBe(true);
  for (const mobileDays of [0, -1, 1.5, 100_000]) expect((await ayse.go("PATCH", "/me/sessions", { mobileDays })).status).toBe(400);

  // Shortened, a phone left unused for longer is signed out.
  await db.update(t.sessions).set({ lastUsedAt: new Date(Date.now() - 40 * DAY) }).where(mine);
  const web = await db.select().from(t.sessions).where(and(eq(t.sessions.userId, ayse.id), eq(t.sessions.client, "web")));
  expect(web).toHaveLength(1);
  const other = await signIn(ayse, "mobile", PHONE);
  expect((await call(other.token!, "PATCH", "/me/sessions", { mobileDays: 30 })).status).toBe(200);
  expect((await ayse.go("GET", "/me")).status).toBe(401);
  expect((await call(other.token!, "GET", "/me")).status).toBe(200);
});

it("lists the cards someone is part of, what they did, and what others did on cards they follow", async () => {
  const owner = await person("Sahip"), ayse = await person("Ayse");
  await join(owner, ayse);
  const { columns } = await board(owner);
  const add = async (title: string, rest: object = {}) => (await owner.at("POST", "/cards", { columnId: columns[0]!.id, title, ...rest })).data.id as string;
  const assigned = await add("Atanan", { assigneeIds: [ayse.id] }), followed = await add("Takip edilen"), part = await add("Alt işli");
  await add("İlgisiz");
  await ayse.at("PATCH", `/cards/${followed}`, { watching: true }, owner.ws);
  const sub = (await owner.at("POST", `/cards/${part}/subtasks`, { title: "Ölç" })).data.id;
  await owner.at("PATCH", `/cards/${part}/subtasks/${sub}`, { assigneeId: ayse.id });

  const mine = (await ayse.at("GET", `/cards?involvedId=${ayse.id}&status=open`, undefined, owner.ws)).data;
  expect(mine.cards.map((card: { id: string }) => card.id).sort()).toEqual([assigned, followed, part].sort());

  await owner.at("POST", `/cards/${followed}/comments`, { body: "Yarın gidiyoruz" });
  await ayse.at("POST", `/cards/${followed}/comments`, { body: "Tamam" }, owner.ws);
  const read = async (of: string) => (await ayse.at("GET", `/activity?of=${of}`, undefined, owner.ws)).data as { id: number; actorId: string; cardId: string; type: string }[];
  const did = await read("mine"), others = await read("followed");
  expect(did.length).toBeGreaterThan(0);
  expect(did.every((item) => item.actorId === ayse.id)).toBe(true);
  expect(others.every((item) => item.actorId !== ayse.id)).toBe(true);
  expect(others).toContainEqual(expect.objectContaining({ cardId: followed, type: "comment.added" }));
  // A subtask makes someone part of a card, not a follower of it.
  expect(others.some((item) => item.cardId === part)).toBe(false);
  // Leaving the workspace ends it.
  await owner.at("DELETE", `/members/${ayse.id}`);
  expect((await ayse.at("GET", "/activity?of=mine", undefined, owner.ws)).status).toBe(404);
});
