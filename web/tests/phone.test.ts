import { randomUUID as id } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { closeDb, db, t } from "../src/server/db";
import { board, call, join, person } from "./helpers";

afterAll(closeDb);

function book() {
  const [plan, done, org, contact, label, first, second] = Array.from({ length: 7 }, () => id());
  const at = (minutes: number) => new Date(Date.UTC(2026, 11, 1, 9, minutes)).toISOString();
  const card = { description: "", dueAt: null, labelIds: [], mine: true, watching: true, subtasks: [], comments: [], createdAt: at(0), lastMovedAt: at(0) };
  return { ids: { plan, done, org, contact, label, first, second }, body: {
    id: id(), name: "Kişisel",
    boards: [{ id: id(), name: "İşler", color: "sage", columns: [{ id: plan, name: "Plan", kind: "normal" }, { id: done, name: "Bitti", kind: "done" }] }],
    labels: [{ id: label, name: "Acil", color: "rose" }], organizations: [{ id: org, name: "Çınarköy", kind: "municipality", phone: "0332" }], contacts: [{ id: contact, organizationId: org, name: "Hakan" }],
    cards: [
      { ...card, id: second, number: 2, columnId: plan, title: "Önce duran", activity: [{ type: "card.created", data: { title: "Önce duran" }, createdAt: at(5) }] },
      { ...card, id: first, number: 1, columnId: plan, title: "Ölçüm", description: "Kuzey", dueAt: at(600), remindMinutes: 60, organizationId: org, contactId: contact, labelIds: [label],
        subtasks: [{ id: id(), title: "Fotoğraf", doneAt: at(3), mine: true }, { id: id(), title: "Rapor", doneAt: null }], comments: [{ id: id(), body: "Bitti sayılır", createdAt: at(9) }],
        activity: [{ type: "card.created", data: { title: "Ölçüm" }, createdAt: at(1) }, { type: "comment.added", data: { excerpt: "Bitti sayılır" }, createdAt: at(9) }] },
    ],
  } };
}

describe("work brought from a phone", () => {
  it("arrives whole, in order, as a workspace of one's own, however often it is sent", async () => {
    const ayse = await person("Ayse"), { ids, body } = book();
    expect((await ayse.go("POST", "/me/import", body)).data).toEqual({ id: body.id, again: false });
    expect((await ayse.go("POST", "/me/import", body)).data).toEqual({ id: body.id, again: true });
    const me = (await ayse.go("GET", "/me")).data;
    expect([me.workspaces.length, me.user.lastWorkspaceId]).toEqual([2, body.id]);
    const { data } = await ayse.at("GET", "/cards?status=all&sort=position&limit=1000", undefined, body.id);
    expect(data.cards.map((card: any) => card.title)).toEqual(["Önce duran", "Ölçüm"]);
    const card = (await ayse.at("GET", `/cards/${ids.first}`, undefined, body.id)).data;
    expect(card).toMatchObject({ number: 1, description: "Kuzey", remindMinutes: 60, organizationId: ids.org, contactId: ids.contact, labelIds: [ids.label], assigneeIds: [ayse.id], watcherIds: [ayse.id], subtasksDone: 1, subtasksTotal: 2, commentCount: 1, lastActivity: { type: "comment.added", actor: "Ayse" } });
    expect(card.subtasks.map((item: any) => [item.title, item.assigneeId])).toEqual([["Fotoğraf", ayse.id], ["Rapor", null]]);
    // Work goes on from there: the next card gets the next number.
    expect((await ayse.at("POST", "/cards", { columnId: ids.plan, title: "Yeni" }, body.id)).data.number).toBe(3);
  });
  it("belongs to who brought it, and is refused whole when it does not fit together", async () => {
    const [ayse, mert] = [await person("Ayse"), await person("Mert")];
    const { body } = book();
    await ayse.go("POST", "/me/import", body);
    expect((await mert.go("POST", "/me/import", body)).status).toBe(404);
    expect((await mert.at("GET", "", undefined, body.id)).status).toBe(404);
    const broken = book();
    broken.body.cards[0].labelIds = [id()] as never[];
    expect((await mert.go("POST", "/me/import", broken.body)).status).toBe(400);
    expect((await db.select().from(t.workspaces).where(eq(t.workspaces.id, broken.body.id))).length).toBe(0);
    // Another workspace's card cannot be taken over by naming it.
    const thief = book();
    thief.body.cards[0].id = body.cards[0].id;
    expect((await mert.go("POST", "/me/import", thief.body)).status).toBe(400);
  });
  it("sends what was made offline twice without making two of it", async () => {
    const ayse = await person("Ayse"), mert = await person("Mert"), at = await board(ayse);
    const card = id(), mine = id(), columnIds = Array.from({ length: 5 }, () => id());
    await ayse.at("POST", "/cards", { id: card, boardId: at.id, title: "Kart" });
    for (const [path, body] of [["/cards/" + card + "/subtasks", { title: "Alt" }], ["/cards/" + card + "/comments", { body: "Not" }], ["/labels", { name: "Acil", color: "rose" }], ["/organizations", { name: "Kurum" }], ["/boards/" + at.id + "/columns", { name: "Yeni" }], ["/boards", { name: "Pano", columnIds }]] as const) {
      const named = { ...body, id: id() };
      const twice = [await ayse.at("POST", path, named), await ayse.at("POST", path, named)];
      expect(twice.map(({ status, data }) => [status, data.id]), path).toEqual([[201, named.id], [201, named.id]]);
    }
    const seen = (await ayse.at("GET", "")).data, open = (await ayse.at("GET", `/cards/${card}`)).data;
    expect([seen.labels.length, seen.organizations.length, seen.boards.length, seen.boards[0].columns.length, open.subtasks.length, open.comments.length]).toEqual([1, 1, 2, 6, 1, 1]);
    expect(seen.boards[1].columns.map((column: any) => column.id)).toEqual(columnIds);
    await ayse.at("POST", "/labels", { id: mine, name: "Benim", color: "sage" });
    expect((await mert.at("POST", "/labels", { id: mine, name: "Onun", color: "sage" })).status).toBe(404);
  });
});

describe("deleting an account", () => {
  it("needs the password, takes what was only theirs and leaves shared work", async () => {
    const [ayse, mert] = [await person("Ayse"), await person("Mert")];
    await join(ayse, mert);
    const at = await board(ayse);
    const card = (await mert.at("POST", "/cards", { boardId: at.id, title: "Ortak", assigneeIds: [mert.id] }, ayse.ws)).data.id;
    await mert.at("POST", `/cards/${card}/comments`, { body: "Kalacak" }, ayse.ws);
    expect((await mert.go("DELETE", "/me", { password: "wrong" })).status).toBe(401);
    // Ayşe owns a workspace someone else is in.
    expect((await ayse.go("DELETE", "/me", { password: "correct horse" })).data.error.code).toBe("last_owner");
    expect((await mert.go("DELETE", "/me", { password: "correct horse" })).status).toBe(200);
    expect((await mert.go("GET", "/me")).status).toBe(401);
    expect((await call(null, "POST", "/auth/login", { email: mert.email, password: "correct horse" })).status).toBe(401);
    expect((await db.select().from(t.workspaces).where(eq(t.workspaces.id, mert.ws))).length).toBe(0);
    const left = (await ayse.at("GET", `/cards/${card}`)).data;
    expect([left.title, left.assigneeIds, left.comments[0].body, left.comments[0].author]).toEqual(["Ortak", [], "Kalacak", null]);
    expect((await ayse.go("DELETE", "/me", { password: "correct horse" })).status).toBe(200);
  });
});
