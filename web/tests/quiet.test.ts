import { and, eq, sql } from "drizzle-orm";
import { afterAll, describe, expect, it, vi } from "vitest";
import { closeDb, db, t } from "../src/server/db";
import { runSummaries } from "../src/server/services/summaries";
import { board, join, person, type Person } from "./helpers";

// The other files run beside this one on the same database and count on every change being told by itself.
vi.mock("../src/server/services/server", async (original) => ({ ...(await original<object>()), quietSeconds: async () => 30 }));
afterAll(closeDb);

const notes = async (who: Person) => (await who.go("GET", "/me/notifications?summaries=true")).data.items as any[];
const held = (who: Person) => db.select().from(t.notifications).where(eq(t.notifications.userId, who.id));
/** As if nobody had touched the card for a while. */
async function wait(cardId: string) {
  await db.update(t.activities).set({ closesAt: sql`now() - interval '1 second'` }).where(eq(t.activities.cardId, cardId));
  await db.update(t.notifications).set({ createdAt: sql`now() - interval '1 second'` }).where(and(eq(t.notifications.cardId, cardId), sql`${t.notifications.createdAt} > now()`));
}
async function team() {
  const [ayse, mert] = [await person("Ayse"), await person("Mert")];
  await join(ayse, mert);
  const { columns } = await board(ayse);
  const { data: card } = await ayse.at("POST", "/cards", { columnId: columns[0]!.id, title: "Montaj", assigneeIds: [mert.id] });
  const move = (who: Person, column: number) => who.at("POST", `/cards/${card.id}/move`, { columnId: columns[column]!.id }, ayse.ws);
  const history = async () => (await ayse.at("GET", `/cards/${card.id}`)).data.activity as any[];
  return { ayse, mert, columns, card, move, history };
}

describe("a card that is still being worked on", () => {
  it("tells its followers once, with everything in it, when it has been left alone", async () => {
    const { ayse, mert, card, move, history } = await team();
    await wait(card.id);
    expect((await notes(mert)).map((item) => item.type)).toEqual(["assigned"]);
    await mert.go("POST", "/me/notifications/read", { all: true });

    await ayse.at("POST", `/cards/${card.id}/comments`, { body: "Malzeme geldi" });
    await move(ayse, 1); await move(ayse, 2);
    expect(await history()).toHaveLength(2);
    expect(await notes(mert)).toHaveLength(1);
    await wait(card.id);
    const [note, ...rest] = await notes(mert);
    expect([note.type, note.data.excerpt, note.data.also.length, rest.length]).toEqual(["moved", "Malzeme geldi", 1, 1]);
    expect((await ayse.at("GET", `/cards/${card.id}`)).data.comments).toHaveLength(1);
    // What comes later is news of its own.
    await move(ayse, 3); await wait(card.id);
    expect((await notes(mert)).map((item) => item.type)).toEqual(["completed", "moved", "assigned"]);
  });
  it("says nothing of what was undone in time", async () => {
    const { ayse, mert, card, move, history } = await team();
    await wait(card.id);
    await move(ayse, 3); await move(ayse, 0);
    expect((await history()).map((item) => item.type)).toEqual(["card.created"]);
    expect(await held(mert)).toHaveLength(1);
    const { data } = await ayse.at("GET", `/cards/${card.id}`);
    expect([data.lastActivity?.type ?? data.activity[0].type, data.completedAt]).toEqual(["card.created", null]);
  });
  it("keeps people apart", async () => {
    const { ayse, mert, card, move, history } = await team();
    await wait(card.id);
    await move(ayse, 1); await move(mert, 2); await move(ayse, 1);
    expect((await history()).map((item) => item.actor)).toEqual(["Ayse", "Mert", "Ayse", "Ayse"]);
  });
  it("does not wait for ever", async () => {
    const { ayse, card, move } = await team();
    await db.update(t.activities).set({ createdAt: sql`now() - interval '110 seconds'` }).where(eq(t.activities.cardId, card.id));
    await move(ayse, 1);
    const [line] = await db.select().from(t.activities).where(eq(t.activities.cardId, card.id));
    expect(line!.closesAt!.getTime() - line!.createdAt.getTime()).toBeLessThanOrEqual(120_000);
  });
  it("follows a comment that is corrected or taken back", async () => {
    const { ayse, mert, card, move, history } = await team();
    await wait(card.id);
    await ayse.at("POST", `/cards/${card.id}/comments`, { body: "Yarin" });
    const { id } = (await ayse.at("GET", `/cards/${card.id}`)).data.comments[0];
    await ayse.at("PATCH", `/cards/${card.id}/comments/${id}`, { body: `@[Mert](${mert.id}) yarın` });
    await move(ayse, 1);
    expect((await held(mert)).find((row) => row.type === "mentioned")!.data.excerpt).toContain("yarın");
    await ayse.at("DELETE", `/cards/${card.id}/comments/${id}`);
    expect((await history())[0].data.also).toBeUndefined();
    await wait(card.id);
    expect((await notes(mert)).map((item) => [item.type, item.data.excerpt])).toEqual([["moved", undefined], ["assigned", undefined]]);
  });
  it("leaves the words of a told line out once the comment is gone", async () => {
    const { ayse, mert, card, move } = await team();
    await wait(card.id);
    await ayse.at("POST", `/cards/${card.id}/comments`, { body: "Gizli" }); await move(ayse, 1); await wait(card.id);
    const { id } = (await ayse.at("GET", `/cards/${card.id}`)).data.comments[0];
    await ayse.at("DELETE", `/cards/${card.id}/comments/${id}`);
    expect(JSON.stringify([await notes(mert), (await ayse.at("GET", `/cards/${card.id}`)).data.activity])).not.toContain("Gizli");
  });
});

it("tells people only what they chose to hear, and the way they chose", async () => {
  const { ayse, mert, card, move } = await team();
  await wait(card.id);
  await mert.go("PATCH", "/me", { prefs: { "notify.moved.app": false, "notify.moved.push": false, "notify.commented.app": false, "notify.commented.email": true } });
  await move(ayse, 1);
  expect(await held(mert)).toHaveLength(1);
  await ayse.at("POST", `/cards/${card.id}/comments`, { body: "Bakar mısın" });
  const [row] = (await held(mert)).filter((item) => item.type === "commented");
  expect([row!.listed, row!.push, row!.email, row!.data.also]).toEqual([false, "pending", "pending", undefined]);
  await wait(card.id);
  expect((await notes(mert)).map((item) => item.type)).toEqual(["assigned"]);
});

describe("the summary of a period", () => {
  it("counts what was done, for oneself, a board or everyone, and can be taken along", async () => {
    const { ayse, mert, card, move } = await team();
    await move(ayse, 3);
    const about = (await ayse.at("GET", "")).data.boards[0].id;
    const read = async (who: Person, of: string) => (await who.at("GET", `/summary?about=${of}&period=day`, undefined, ayse.ws)).data;
    for (const [who, of] of [[mert, "me"], [ayse, "me"], [ayse, about], [mert, "workspace"]] as const) {
      const data = await read(who, of);
      expect(data.numbers[0].value).toBe(1);
      expect(data.markdown).toContain(`/c/${card.id})`);
      expect(data.file).toMatch(/^panok-ozet-[a-z0-9-]+\.md$/);
    }
    const stranger = await person("Yabanci");
    // Told in the language of the screen that asks.
    for (const [lang, word] of [["en", "Daily summary"], ["tr", "Günlük özet"]]) expect((await ayse.at("GET", `/summary?about=me&period=day&lang=${lang}`)).data.markdown).toContain(word);
    expect((await stranger.at("GET", `/summary?about=${about}&period=day`)).status).toBe(404);
    expect((await stranger.at("PUT", "/summaries", { about, period: "day", via: "md" })).status).toBe(404);
  });
  it("comes once at the end of each period, the way it was asked for, and not when nothing happened", async () => {
    const { ayse, mert } = await team();
    for (const via of ["mail", "md"] as const) await mert.at("PUT", "/summaries", { about: "workspace", period: "day", via }, ayse.ws);
    await mert.at("PUT", "/summaries", { about: "me", period: "week", via: "mail" }, ayse.ws);
    expect((await mert.at("GET", "/summaries", undefined, ayse.ws)).data).toHaveLength(2);
    const mine = async () => (await held(mert)).filter((row) => row.type === "summary");
    await runSummaries();
    expect(await mine()).toHaveLength(0);
    const tomorrow = new Date(Date.now() + 86_400_000);
    await Promise.all([runSummaries(tomorrow), runSummaries(tomorrow)]);
    const daily = (await mine()).filter((row) => row.data.period === "day");
    expect(daily.map((row) => [row.listed, row.push !== "none", row.email, row.cardId])).toEqual([[true, true, "none", null]]);
    expect((await notes(mert)).some((item) => item.type === "summary")).toBe(true);
    // The app in the shops knows nothing of them.
    expect((await mert.go("GET", "/me/notifications")).data.items.some((item: any) => item.type === "summary")).toBe(false);
    const before = (await mine()).length;
    await runSummaries(new Date(tomorrow.getTime() + 86_400_000));
    expect((await mine()).filter((row) => row.data.period === "day")).toHaveLength(1);
    expect((await mine()).length - before).toBeLessThanOrEqual(1);
    await mert.at("PUT", "/summaries", { about: "workspace", period: "day", via: null }, ayse.ws);
    expect((await mert.at("GET", "/summaries", undefined, ayse.ws)).data).toHaveLength(1);
  });
});

it("lets only an administrator say how long to wait", async () => {
  const [boss, ayse] = [await person("Sef"), await person("Ayse")];
  await db.update(t.users).set({ isAdmin: true }).where(eq(t.users.id, boss.id));
  expect((await ayse.go("PATCH", "/admin/settings", { quietSeconds: 0 })).status).toBe(403);
  for (const quietSeconds of [-1, 2, 601, 1.5]) expect((await boss.go("PATCH", "/admin/settings", { quietSeconds })).status).toBe(400);
  // 0, as the files beside this one need it.
  expect((await boss.go("PATCH", "/admin/settings", { quietSeconds: 0 })).status).toBe(200);
  expect((await boss.go("GET", "/admin/events")).data.some((item: any) => item.type === "server.quiet" && item.actorId === boss.id)).toBe(true);
});
