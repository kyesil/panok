import { sql } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { closeDb, db } from "../src/server/db";
import { board, call, join, person } from "./helpers";

afterAll(closeDb);

describe("workspace isolation", () => {
  it("never reads or links across workspaces", async () => {
    const [ayse, veli] = [await person("Ayse"), await person("Veli")];
    const [mine, theirs] = [await board(ayse), await board(veli)];
    const { data: card } = await ayse.at("POST", "/cards", { columnId: mine.columns[0].id, title: "Gizli" });
    const { data: org } = await veli.at("POST", "/organizations", { name: "Veli A.Ş." });
    const { data: label } = await veli.at("POST", "/labels", { name: "x", color: "sky" });
    for (const [method, path, payload] of [
      ["GET", `/cards/${card.id}`], ["PATCH", `/cards/${card.id}`, { title: "Ele geçti" }], ["POST", `/cards/${card.id}/move`, { columnId: theirs.columns[0].id }],
      ["POST", `/cards/${card.id}/comments`, { body: "selam" }], ["DELETE", `/cards/${card.id}`], ["PATCH", `/boards/${mine.id}`, { name: "x" }],
      ["POST", `/cards/${card.id}/files`, { name: "a.txt", mime: "text/plain", size: 3 }],
    ] as const) expect([path, (await veli.at(method, path, payload)).status]).toEqual([path, 404]);
    for (const patch of [{ organizationId: org.id }, { labelIds: [label.id] }, { assigneeIds: [veli.id] }]) {
      expect((await ayse.at("PATCH", `/cards/${card.id}`, patch)).status).toBeGreaterThanOrEqual(400);
    }
    expect((await ayse.at("POST", `/cards/${card.id}/move`, { columnId: theirs.columns[0].id })).status).toBe(404);
    expect((await ayse.at("GET", `/cards?boardIds=${theirs.id}`)).data.total).toBe(0);
    expect((await veli.go("GET", `/w/${ayse.ws}`)).status).toBe(404);
  });
});

describe("cards", () => {
  it("finishes a job when it enters the done column and reopens it when it leaves", async () => {
    const ayse = await person("Ayse");
    const { columns } = await board(ayse);
    const { data: card } = await ayse.at("POST", "/cards", { columnId: columns[0].id, title: "Ölçüm" });
    await ayse.at("POST", `/cards/${card.id}/move`, { columnId: columns[3].id });
    let { data } = await ayse.at("GET", `/cards/${card.id}`);
    expect(data.completedAt).toBeTruthy();
    expect(data.lastActivity.type).toBe("card.completed");
    await ayse.at("POST", `/cards/${card.id}/move`, { columnId: columns[4].id });
    ({ data } = await ayse.at("GET", `/cards/${card.id}`));
    expect(data.completedAt).toBeNull();
    expect((await ayse.at("GET", "/cards?status=cancelled")).data.total).toBe(1);
  });
  it("applies a new column kind to the cards already there, and never deletes cards with a column", async () => {
    const ayse = await person("Ayse");
    const { id, columns } = await board(ayse);
    const { data: card } = await ayse.at("POST", "/cards", { columnId: columns[1].id, title: "Teslim" });
    await ayse.at("PATCH", `/boards/${id}/columns/${columns[1].id}`, { kind: "done" });
    expect((await ayse.at("GET", `/cards/${card.id}`)).data.completedAt).toBeTruthy();
    expect((await ayse.at("DELETE", `/boards/${id}/columns/${columns[1].id}`)).data.error.code).toBe("column_not_empty");
    await ayse.at("DELETE", `/boards/${id}/columns/${columns[1].id}?moveTo=${columns[0].id}`);
    expect((await ayse.at("GET", `/cards/${card.id}`)).data).toMatchObject({ columnId: columns[0].id, completedAt: null });
  });
  it("survives many people adding and moving at the same moment", async () => {
    const [ayse, mehmet] = [await person("Ayse"), await person("Mehmet")];
    await join(ayse, mehmet);
    const { columns } = await board(ayse);
    const made = await Promise.all(Array.from({ length: 12 }, (_, i) => (i % 2 ? ayse : mehmet).at("POST", "/cards", { columnId: columns[0].id, title: `İş ${i}` }, ayse.ws)));
    expect(made.every((response) => response.status === 201)).toBe(true);
    expect(new Set(made.map((response) => response.data.number)).size).toBe(12);
    const anchor = made[0].data.id;
    const moves = await Promise.all(made.slice(1).map((card, i) => (i % 2 ? ayse : mehmet).at("POST", `/cards/${card.data.id}/move`, { columnId: columns[i % 3].id, beforeId: anchor }, ayse.ws)));
    expect(moves.every((response) => response.status === 200)).toBe(true);
    const { rows } = await db.execute(sql`select column_id, position, count(*) from cards where workspace_id = ${ayse.ws} group by 1, 2 having count(*) > 1`);
    expect(rows).toHaveLength(0);
  });
  it("puts a card where it was dropped and refuses an undo based on an old picture", async () => {
    const ayse = await person("Ayse");
    const { columns } = await board(ayse);
    const ids: string[] = [];
    for (const title of ["a", "b", "c"]) ids.push((await ayse.at("POST", "/cards", { columnId: columns[0].id, title })).data.id);
    const { data: moved } = await ayse.at("POST", `/cards/${ids[2]}/move`, { columnId: columns[0].id, beforeId: ids[0] });
    const order = async () => (await ayse.at("GET", `/cards?columnId=${columns[0].id}&sort=position`)).data.cards.map((card: any) => card.title).join("");
    expect(await order()).toBe("cab");
    await ayse.at("POST", `/cards/${ids[2]}/move`, { columnId: columns[1].id });
    expect((await ayse.at("POST", `/cards/${ids[2]}/move`, { columnId: columns[0].id, version: moved.version })).status).toBe(409);
  });
  it("answers a repeated create with the same card", async () => {
    const ayse = await person("Ayse");
    const { columns } = await board(ayse);
    const payload = { id: crypto.randomUUID(), columnId: columns[0].id, title: "Bir kez" };
    const [one, two] = await Promise.all([ayse.at("POST", "/cards", payload), ayse.at("POST", "/cards", payload)]);
    expect(one.data.number).toBe(two.data.number);
  });
  it("finds Turkish words however they are typed", async () => {
    const ayse = await person("Ayse");
    const { columns } = await board(ayse);
    await ayse.at("POST", "/cards", { columnId: columns[0].id, title: "ISPARTA Belediyesi içme suyu %50" });
    for (const q of ["ısparta", "isparta", "ICME SUYU", "%50", "#1"]) expect([q, (await ayse.at("GET", `/cards?q=${encodeURIComponent(q)}`)).data.total]).toEqual([q, 1]);
    expect((await ayse.at("GET", "/cards?q=%25%25")).data.total).toBe(0);
  });
  it("archives before deleting", async () => {
    const ayse = await person("Ayse");
    const { columns } = await board(ayse);
    const { data: card } = await ayse.at("POST", "/cards", { columnId: columns[0].id, title: "Sil" });
    expect((await ayse.at("DELETE", `/cards/${card.id}`)).status).toBe(409);
    await ayse.at("PATCH", `/cards/${card.id}`, { archived: true });
    expect((await ayse.at("GET", "/cards")).data.total).toBe(0);
    expect((await ayse.at("GET", `/cards/${card.id}`)).status).toBe(200);
    expect((await ayse.at("DELETE", `/cards/${card.id}`)).status).toBe(200);
    expect((await ayse.at("GET", `/cards/${card.id}`)).status).toBe(404);
  });
});

describe("files", () => {
  it("accepts a file only once its bytes really arrived", async () => {
    const [ayse, mehmet] = [await person("Ayse"), await person("Mehmet")];
    await join(ayse, mehmet);
    const { columns } = await board(ayse);
    const { data: card } = await ayse.at("POST", "/cards", { columnId: columns[0].id, title: "Dosya" });
    const bytes = new TextEncoder().encode("<script>alert(1)</script>");
    const { data: upload } = await ayse.at("POST", `/cards/${card.id}/files`, { name: "Şartname \"1\".html", mime: "text/html", size: bytes.length });
    const done = `/cards/${card.id}/files/${upload.id}/done`;
    expect((await ayse.at("POST", done)).data.error.code).toBe("upload_incomplete");
    expect((await call(mehmet.token, "PUT", `/uploads/${upload.id}`, bytes)).status).toBe(404);
    expect((await call(ayse.token, "PUT", `/uploads/${upload.id}`, bytes.slice(1))).data.error.code).toBe("upload_incomplete");
    expect((await call(ayse.token, "PUT", `/uploads/${upload.id}`, bytes)).status).toBe(200);
    expect((await ayse.at("POST", done)).status).toBe(200);
    expect((await call(ayse.token, "PUT", `/uploads/${upload.id}`, bytes)).status).toBe(404);
    const file = await mehmet.at("GET", `/cards/${card.id}/files/${upload.id}`, undefined, ayse.ws);
    expect(file.data).toBe("<script>alert(1)</script>");
    expect(file.headers.get("content-type")).toBe("application/octet-stream");
    expect(file.headers.get("content-disposition")).toMatch(/^attachment/);
    expect((await ayse.at("POST", `/cards/${card.id}/files`, { name: "x", mime: "a/b", size: 10 ** 12 })).status).toBe(413);
  });
});
