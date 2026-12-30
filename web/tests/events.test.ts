import { afterAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { closeDb, db, t } from "../src/server/db";
import { board, join, person } from "./helpers";
afterAll(closeDb);

describe("everything that happened, sifted", () => {
  it("by whom, where, what, when and what was said", async () => {
    const [ayse, mert] = [await person("Ayse"), await person("Mert")];
    await join(ayse, mert);
    const one = await board(ayse);
    const made = await ayse.at("POST", "/boards", { name: "Satış" });
    const two = (await ayse.at("GET", "")).data.boards.find((item: { id: string }) => item.id === made.data.id);
    const { data: pump } = await ayse.at("POST", "/cards", { columnId: one.columns[0]!.id, title: "Pompa İstasyonu" });
    const { data: offer } = await ayse.at("POST", "/cards", { columnId: two.columns[0]!.id, title: "Teklif" });
    await mert.at("POST", `/cards/${pump.id}/comments`, { body: `${"Uzun bir not. ".repeat(20)} Vana SÖKÜLDÜ %100` }, ayse.ws);
    await mert.at("POST", `/cards/${offer.id}/move`, { columnId: two.columns[3]!.id }, ayse.ws);
    await ayse.at("PATCH", `/cards/${offer.id}`, { title: "Son teklif" });
    const ask = async (query: Record<string, string>, who = ayse) => { const { data } = await who.at("GET", `/events?${new URLSearchParams(query)}`, undefined, ayse.ws); return data.items.map((item: any) => item.type); };

    expect(await ask({})).toEqual(["card.renamed", "card.completed", "comment.added", "card.created", "card.created"]);
    expect(await ask({ actorIds: mert.id })).toEqual(["card.completed", "comment.added"]);
    expect(await ask({ boardIds: one.id })).toEqual(["comment.added", "card.created"]);
    expect(await ask({ kinds: "moved,comment" })).toEqual(["card.completed", "comment.added"]);
    // The whole of what was written, beyond what the line shows; without regard to case and accents.
    expect(await ask({ q: "vana sokuldu" })).toEqual(["comment.added"]);
    expect(await ask({ q: "istasyonu" })).toEqual(["comment.added", "card.created"]);
    expect([await ask({ q: "100%" }), await ask({ q: "%" })]).toEqual([[], ["comment.added"]]);
    // Not what the line is made of inside.
    expect([await ask({ q: "excerpt" }), await ask({ q: pump.id })]).toEqual([[], []]);

    await db.update(t.activities).set({ createdAt: new Date("2026-03-10T21:30:00Z") }).where(eq(t.activities.cardId, pump.id));
    expect(await ask({ from: "2026-03-10T21:00:00Z", to: "2026-03-11T21:00:00Z" })).toEqual(["comment.added", "card.created"]);
    expect(await ask({ to: "2026-03-10T21:30:00Z" })).toEqual([]);

    const { data: first } = await ayse.at("GET", "/events?limit=2");
    const { data: next } = await ayse.at("GET", `/events?limit=3&before=${first.items[1].id}`);
    expect([first.items.length, first.more, next.items.length, next.more]).toEqual([2, true, 3, false]);
    expect((await ayse.at("GET", "/events?kinds=nonsense")).status).toBe(400);

    // Every step of a line counts, and what a blocked person wrote is not found.
    await db.update(t.activities).set({ data: { fromName: "Plan", toName: "Bitti", also: [{ type: "file.added", data: { name: "kroki.pdf" } }] } }).where(and(eq(t.activities.cardId, offer.id), eq(t.activities.type, "card.completed")));
    expect([await ask({ kinds: "file" }), await ask({ q: "kroki" })]).toEqual([["card.completed"], ["card.completed"]]);
    await db.insert(t.blocks).values({ userId: ayse.id, blockedId: mert.id });
    expect([await ask({ q: "sokuldu" }), await ask({ q: "kroki" }), await ask({ kinds: "file" }), await ask({ q: "sokuldu" }, mert)]).toEqual([[], [], [], ["comment.added"]]);
  });
});
