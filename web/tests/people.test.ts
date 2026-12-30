import { eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { closeDb, db, t } from "../src/server/db";
import { runReminders } from "../src/server/services/reminders";
import { board, call, join, person } from "./helpers";

afterAll(closeDb);
const settle = () => new Promise((resolve) => setTimeout(resolve, 150));

describe("people hear about what concerns them", () => {
  it("notifies the assignee, the mentioned and the followers once each, never the actor", async () => {
    const [ayse, mehmet, veli] = [await person("Ayse"), await person("Mehmet"), await person("Veli")];
    await join(ayse, mehmet); await join(ayse, veli);
    const { columns } = await board(ayse);
    const { data: card } = await ayse.at("POST", "/cards", { columnId: columns[0].id, title: "Sunum", assigneeIds: [mehmet.id] });
    await ayse.at("POST", `/cards/${card.id}/comments`, { body: `@[Veli](${veli.id}) bakar mısın` });
    await mehmet.at("POST", `/cards/${card.id}/move`, { columnId: columns[3].id }, ayse.ws);
    await settle();
    const types = async (who: typeof ayse) => (await who.go("GET", "/me/notifications")).data.items.map((item: any) => item.type).reverse();
    expect(await types(mehmet)).toEqual(["assigned", "commented"]);
    expect(await types(veli)).toEqual(["mentioned", "completed"]);
    expect(await types(ayse)).toEqual(["completed"]);
    await veli.go("POST", "/me/notifications/read", { cardId: card.id });
    expect((await veli.go("GET", "/me/notifications")).data.unread).toBe(0);
    const { data: detail } = await ayse.at("GET", `/cards/${card.id}`);
    expect(detail.watcherIds).toContain(veli.id);
    await ayse.at("DELETE", `/cards/${card.id}/comments/${detail.comments[0].id}`);
    expect(await types(veli)).toEqual(["completed"]);
  });
  it("reminds once per due time, however many workers run, and again after rescheduling", async () => {
    const [ayse, mehmet] = [await person("Ayse"), await person("Mehmet")];
    await join(ayse, mehmet);
    const { columns } = await board(ayse);
    const { data: card } = await ayse.at("POST", "/cards", { columnId: columns[0].id, title: "Ziyaret", assigneeIds: [mehmet.id] });
    const soon = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString();
    await ayse.at("PATCH", `/cards/${card.id}`, { dueAt: soon(20), dueHasTime: true, remindMinutes: 30 });
    await Promise.all([runReminders(), runReminders(), runReminders()]);
    const count = async () => (await db.select().from(t.notifications).where(eq(t.notifications.userId, mehmet.id))).filter((row) => row.type === "reminder").length;
    expect(await count()).toBe(1);
    await ayse.at("PATCH", `/cards/${card.id}`, { dueAt: soon(25) });
    await runReminders(); await runReminders();
    expect(await count()).toBe(2);
    await ayse.at("PATCH", `/cards/${card.id}`, { dueAt: soon(28) });
    await ayse.at("POST", `/cards/${card.id}/move`, { columnId: columns[3].id });
    await runReminders();
    expect(await count()).toBe(2);
  });
});

describe("sync", () => {
  it("reports exactly what moved since a revision, with no gaps under concurrency", async () => {
    const ayse = await person("Ayse");
    const { id, columns } = await board(ayse);
    const { data: start } = await ayse.at("GET", "");
    const seen = new Set<string>();
    let since = start.seq;
    const writes = Promise.all(Array.from({ length: 15 }, (_, i) => ayse.at("POST", "/cards", { columnId: columns[0].id, title: `s${i}` })));
    let done = false;
    void writes.then(() => { done = true; });
    while (true) {
      const last = done;
      const { data } = await ayse.at("GET", `/sync?since=${since}`);
      expect(data.resync).toBe(false);
      data.cardIds.forEach((card: string) => seen.add(card));
      since = data.seq;
      if (last) break;
    }
    expect([...seen].sort()).toEqual((await writes).map((response) => response.data.id).sort());
    expect((await ayse.at("GET", `/sync?since=${since}`)).data).toMatchObject({ seq: since, boardIds: [] });
    await db.delete(t.changes).where(eq(t.changes.workspaceId, ayse.ws));
    expect((await ayse.at("GET", `/sync?since=${start.seq}`)).data.resync).toBe(true);
    expect(id).toBeTruthy();
  });
});

describe("MCP", () => {
  const rpc = (key: string, method: string, params: unknown = {}) => call(key, "POST", "/mcp", { jsonrpc: "2.0", id: 1, method, params }, { accept: "application/json, text/event-stream" });
  it("serves only the key's workspace and only what the key may do", async () => {
    const [ayse, veli] = [await person("Ayse"), await person("Veli")];
    const { columns } = await board(ayse);
    const { data: org } = await ayse.at("POST", "/organizations", { name: "Isparta Belediyesi", phone: "0246 000 00 00" });
    const { data: contact } = await ayse.at("POST", `/organizations/${org.id}/contacts`, { name: "Zeynep", phone: "0555 000 00 00" });
    const { data: card } = await ayse.at("POST", "/cards", { columnId: columns[0].id, title: "Ölçüm", contactId: contact.id });
    const { data: read } = await ayse.go("POST", "/me/keys", { name: "Claude", workspaceId: ayse.ws });
    expect((await ayse.go("POST", "/me/keys", { name: "x", workspaceId: veli.ws })).status).toBe(404);

    const init = await rpc(read.token, "initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "1" } });
    expect(init.data.result.serverInfo.name).toBe("panok");
    const names = (await rpc(read.token, "tools/list")).data.result.tools.map((tool: any) => tool.name);
    expect(names).toEqual(["list_boards", "search_cards", "get_card", "search_files", "read_file", "recent_activity", "period_report", "summary"]);
    const use = async (key: string, name: string, args: unknown = {}) => { const { data } = await rpc(key, "tools/call", { name, arguments: args }); return data.result.isError ? data.result : JSON.parse(data.result.content[0].text); };
    expect(await use(read.token, "search_cards", { text: "ölçüm" })).toMatchObject({ total: 1, cards: [{ column: "Plan", institution: "Isparta Belediyesi" }] });
    const hidden = await use(read.token, "get_card", { number: 1 });
    expect(JSON.stringify(hidden)).not.toMatch(/0555|0246/);
    expect((await use(read.token, "summary")).total).toMatchObject({ open: 1, unassigned: 1 });
    expect((await call(read.token, "POST", `/w/${ayse.ws}/cards`, { columnId: columns[0].id, title: "x" })).data.error.code).toBe("read_only_key");
    expect((await call(read.token, "GET", "/me")).status).toBe(403);
    expect((await call(read.token, "GET", `/w/${veli.ws}`)).status).toBe(404);

    const { data: write } = await ayse.go("POST", "/me/keys", { name: "Ajan", workspaceId: ayse.ws, scope: "write", contacts: true });
    expect(JSON.stringify(await use(write.token, "get_card", { card_id: card.id }))).toMatch(/0555/);
    await use(write.token, "move_card", { card_id: card.id, column_id: columns[3].id });
    expect((await use(write.token, "search_cards", { state: "done" })).total).toBe(1);
    const { data: keys } = await ayse.go("GET", "/me/keys");
    for (const key of keys) await ayse.go("DELETE", `/me/keys/${key.id}`);
    expect((await rpc(write.token, "tools/list")).status).toBe(401);
  });
});

it("protects maintenance", async () => {
  expect((await call(null, "GET", "/cron/run")).status).toBe(401);
  expect((await call("cron", "GET", "/cron/run")).data).toHaveProperty("reminders");
});
