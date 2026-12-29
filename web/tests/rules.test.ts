import { and, eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { closeDb, db, t } from "../src/server/db";
import { emptyTrash } from "../src/server/services/files";
import { runReminders } from "../src/server/services/reminders";
import { board, call, join, person } from "./helpers";

afterAll(closeDb);
const team = async () => { const [ayse, mert] = [await person("Ayse"), await person("Mert")]; await join(ayse, mert); return { ayse, mert, ...(await board(ayse)) }; };
const pending = (userId: string) => db.select().from(t.notifications).where(and(eq(t.notifications.userId, userId), eq(t.notifications.push, "pending")));

describe("keys and rights", () => {
  it("lets a write key work on cards and nothing else, even when its owner owns the workspace", async () => {
    const ayse = await person("Ayse");
    const { id, columns } = await board(ayse);
    const { data: { token } } = await ayse.go("POST", "/me/keys", { name: "bot", workspaceId: ayse.ws, scope: "write" });
    const key = (method: string, path: string, body?: unknown) => call(token, method, `/w/${ayse.ws}${path}`, body);
    const made = await key("POST", "/cards", { columnId: columns[0].id, title: "Anahtarla" });
    expect(made.status).toBe(201);
    expect((await key("POST", `/cards/${made.data.id}/comments`, { body: "not" })).status).toBe(201);
    expect((await key("PATCH", `/cards/${made.data.id}`, { title: "Yeni" })).status).toBe(200);
    expect((await key("GET", "")).data.role).toBe("member");
    for (const [method, path, body] of [["DELETE", ""], ["PATCH", "", { name: "x" }], ["DELETE", `/boards/${id}`], ["POST", "/invites", { email: "a@b.test" }], ["GET", "/invites"],
      ["PUT", "/ai", {}], ["DELETE", "/ai"], ["POST", "/ai/ask", {}], ["DELETE", `/members/${ayse.id}`], ["POST", "/organizations", { name: "x" }], ["DELETE", `/cards/${made.data.id}`]] as const)
      expect((await key(method, path, body)).status, `${method} ${path}`).toBe(403);
  });
});

describe("two people at once", () => {
  it("merges assignments and labels, and refuses to overwrite a changed description or a moved card", async () => {
    const { ayse, mert, columns } = await team();
    const { data: card } = await ayse.at("POST", "/cards", { columnId: columns[0].id, title: "Ortak" });
    await Promise.all([ayse.at("PATCH", `/cards/${card.id}`, { assign: [ayse.id] }), mert.at("PATCH", `/cards/${card.id}`, { assign: [mert.id] }, ayse.ws)]);
    expect((await ayse.at("GET", `/cards/${card.id}`)).data.assigneeIds.sort()).toEqual([ayse.id, mert.id].sort());
    expect((await ayse.at("PATCH", `/cards/${card.id}`, { description: "bir", descriptionWas: "" })).status).toBe(200);
    const late = await mert.at("PATCH", `/cards/${card.id}`, { description: "iki", descriptionWas: "" }, ayse.ws);
    expect([late.status, late.data.error.details.description]).toEqual([409, "bir"]);
    const moved = await ayse.at("POST", `/cards/${card.id}/move`, { columnId: columns[1].id, fromColumnId: columns[0].id });
    expect(moved.data.was).toEqual({ columnId: columns[0].id, beforeId: null });
    expect((await mert.at("POST", `/cards/${card.id}/move`, { columnId: columns[2].id, fromColumnId: columns[0].id }, ayse.ws)).status).toBe(409);
  });
  it("says exactly where a card stood", async () => {
    const { ayse, columns } = await team();
    const ids: string[] = [];
    for (const title of ["A", "B", "C"]) ids.push((await ayse.at("POST", "/cards", { columnId: columns[0].id, title })).data.id);
    const { data } = await ayse.at("POST", `/cards/${ids[1]}/move`, { columnId: columns[3].id });
    expect(data.was.beforeId).toBe(ids[2]);
    await ayse.at("POST", `/cards/${ids[1]}/move`, { ...data.was, version: data.version });
    expect((await ayse.at("GET", `/cards?columnId=${columns[0].id}&sort=position`)).data.cards.map((card: any) => card.title)).toEqual(["A", "B", "C"]);
  });
});

describe("deliveries", () => {
  it("withdraws what a removed member has not been sent yet", async () => {
    const { ayse, mert, columns } = await team();
    const [note] = [(await ayse.at("POST", "/cards", { columnId: columns[0].id, title: "Gizli" })).data];
    await db.insert(t.notifications).values({ userId: mert.id, workspaceId: ayse.ws, boardId: (await ayse.at("GET", `/cards/${note.id}`)).data.boardId, cardId: note.id, type: "mentioned", push: "pending", leasedUntil: new Date(Date.now() + 60_000) });
    expect(await pending(mert.id)).toHaveLength(1);
    await ayse.at("DELETE", `/members/${mert.id}`);
    expect(await pending(mert.id)).toHaveLength(0);
  });
  it("does not remind about a job on an archived board, and accepts a reminder at creation", async () => {
    const { ayse, id, columns } = await team();
    await ayse.at("POST", "/cards", { columnId: columns[0].id, title: "Ziyaret", assigneeIds: [ayse.id], dueAt: new Date(Date.now() + 600_000).toISOString(), dueHasTime: true, remindMinutes: 30 });
    const count = async () => (await db.select().from(t.notifications).where(and(eq(t.notifications.userId, ayse.id), eq(t.notifications.type, "reminder")))).length;
    await ayse.at("PATCH", `/boards/${id}`, { archived: true });
    await runReminders();
    expect(await count()).toBe(0);
    await ayse.at("PATCH", `/boards/${id}`, { archived: false });
    await runReminders();
    expect(await count()).toBe(1);
  });
  it("tells someone named only when a comment is edited, once", async () => {
    const { ayse, mert, columns } = await team();
    const { data: card } = await ayse.at("POST", "/cards", { columnId: columns[0].id, title: "Yorum" });
    const { data: comment } = await ayse.at("POST", `/cards/${card.id}/comments`, { body: "bakalım" });
    for (const body of [`@[Mert](${mert.id}) bakar mısın`, `@[Mert](${mert.id}) bakar mısın lütfen`]) await ayse.at("PATCH", `/cards/${card.id}/comments/${comment.id}`, { body });
    const notes = (await mert.go("GET", "/me/notifications")).data.items;
    expect(notes.map((item: any) => item.type)).toEqual(["mentioned"]);
    expect((await ayse.at("GET", `/cards/${card.id}`)).data.lastActivity.data.excerpt).toBe("@Mert bakar mısın lütfen");
  });
});

describe("boards", () => {
  it("starts new work in a working column, wherever the finished one stands", async () => {
    const { ayse, id, columns } = await team();
    await ayse.at("PATCH", `/boards/${id}/columns/${columns[3].id}`, { beforeId: columns[0].id });
    const { data } = await ayse.at("POST", "/cards", { boardId: id, title: "Yeni" });
    expect((await ayse.at("GET", `/cards/${data.id}`)).data.columnId).toBe(columns[0].id);
  });
  it("tells open cards when their column goes, and removes files with a board", async () => {
    const { ayse, id, columns } = await team();
    const { data: card } = await ayse.at("POST", "/cards", { columnId: columns[0].id, title: "Dosyalı" });
    const { data: { seq } } = await ayse.at("GET", "");
    await ayse.at("DELETE", `/boards/${id}/columns/${columns[0].id}?moveTo=${columns[1].id}`);
    expect((await ayse.at("GET", `/sync?since=${seq}`)).data.cardIds).toEqual([card.id]);
    expect((await ayse.at("GET", `/cards/${card.id}`)).data.activity[0].type).toBe("card.moved");
    const key = `test/${card.id}`;
    await db.insert(t.attachments).values({ workspaceId: ayse.ws, cardId: card.id, name: "a.txt", mime: "text/plain", size: 1, storageKey: key, status: "ready" });
    await ayse.at("DELETE", `/boards/${id}`);
    expect(await db.select().from(t.trash).where(eq(t.trash.key, key))).toHaveLength(1);
    await emptyTrash();
    expect(await db.select().from(t.trash).where(eq(t.trash.key, key))).toHaveLength(0);
  });
});
