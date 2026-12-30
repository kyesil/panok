import { describe, expect, it } from "vitest";
import { describeLine, describeNotification, describeOnCard } from "../src/lib/describe";
import { calendar, dayStart, lastEnd, periodAt } from "../src/lib/periods";
import { addStep, lineOf, type Step } from "../src/lib/steps";

const line = (...steps: Step[]) => steps.reduce<Step[]>(addStep, []);
const move = (from: string, to: string, fromKind = "normal", toKind = "normal"): Step => ({ type: toKind === "done" ? "card.completed" : "card.moved", data: { from, to, fromName: from, toName: to, fromKind, toKind } });
const due = (dueAt: string | null, was: string | null): Step => ({ type: "card.due", data: { dueAt, hasTime: false, was: { dueAt: was, hasTime: false } } });
const people = (type: string, ...ids: string[]): Step => ({ type, data: { ids, names: ids.map((id) => id.toUpperCase()) } });

describe("what one person does in one go is one line", () => {
  it("keeps where a card came from and where it ended", () => {
    const [step, ...more] = line(move("Plan", "Bekliyor"), move("Bekliyor", "Yapılıyor"));
    expect(more).toEqual([]);
    expect(describeLine("tr", step!.type, step!.data)).toBe("kartı taşıdı: Plan → Yapılıyor");
    expect(line(move("Yapılıyor", "Bitti", "normal", "done"), move("Bitti", "Plan", "done", "normal"))[0]!.type).toBe("card.moved");
    expect(line(move("Bitti", "Plan", "done", "normal"), move("Plan", "İptal", "normal", "cancelled"))[0]!.data.from).toBe("Bitti");
  });
  it("forgets what was undone", () => {
    expect(line(move("Plan", "Bitti", "normal", "done"), move("Bitti", "Plan", "done", "normal"))).toEqual([]);
    expect(line(due("2026-01-05T00:00:00.000Z", null), due(null, "2026-01-05T00:00:00.000Z"))).toEqual([]);
    expect(line(people("card.assigned", "a", "b"), people("card.unassigned", "a"))).toEqual([people("card.assigned", "b")]);
    expect(line(people("card.unassigned", "a"), people("card.assigned", "a"))).toEqual([]);
    expect(line({ type: "card.archived", data: {} }, { type: "card.restored", data: {} })).toEqual([]);
    expect(line({ type: "subtask.done", data: { id: "1" } }, { type: "subtask.undone", data: { id: "2" } })).toHaveLength(2);
    expect(line({ type: "file.added", data: { id: "1", name: "a.pdf" } }, { type: "file.removed", data: { id: "1", name: "a.pdf" } })).toEqual([]);
  });
  it("says it in one sentence, the weightiest first", () => {
    const { type, data } = lineOf(line({ type: "comment.added", data: { commentId: "1", excerpt: "Malzeme geldi" } }, due("2026-01-05T00:00:00.000Z", null), move("Plan", "Yapılıyor")));
    expect(type).toBe("card.moved");
    expect(describeLine("tr", type, data, "UTC")).toMatch(/^kartı taşıdı: Plan → Yapılıyor, “Malzeme geldi”, tarihi 5 Oca.* yaptı$/);
    expect(describeOnCard("tr", type, data, "UTC")[1]).toContain("“Malzeme geldi”");
    expect(describeNotification("tr", "moved", { ...data, actor: "Kamil" }, "UTC")).toContain("yorum yazdı");
  });
});

describe("a period ends at the chosen hour, where someone lives", () => {
  const zone = "Europe/Istanbul", at = (text: string) => new Date(`${text}+03:00`), iso = (text: string) => at(text).toISOString();
  it("finds the last end", () => {
    expect(lastEnd("day", at("2026-12-30T17:59:59"), zone).toISOString()).toBe(iso("2026-12-29T18:00:00"));
    expect(lastEnd("day", at("2026-12-30T18:00:00"), zone).toISOString()).toBe(iso("2026-12-30T18:00:00"));
    expect(lastEnd("week", at("2026-12-30T12:00:00"), zone).toISOString()).toBe(iso("2026-12-25T18:00:00"));
    expect(lastEnd("month", at("2026-12-30T12:00:00"), zone, 9).toISOString()).toBe(iso("2026-11-30T09:00:00"));
    expect(lastEnd("year", at("2026-12-31T18:30:00"), zone).toISOString()).toBe(iso("2026-12-31T18:00:00"));
  });
  it("leaves no gap between one and the next, also when the clocks change", () => {
    const now = new Date("2026-03-29T20:00:00Z");
    const { from, to } = periodAt("day", "last", now, "Europe/Berlin");
    expect([from.toISOString(), to.toISOString()]).toEqual(["2026-03-28T17:00:00.000Z", "2026-03-29T16:00:00.000Z"]);
    expect(periodAt("day", "current", now, "Europe/Berlin").from).toEqual(to);
  });
});

it("knows the days of last week and last month where someone lives", () => {
  // Monday and February have begun in Istanbul; in London neither has.
  const now = new Date("2027-01-31T21:30:00Z");
  expect(calendar(now, "Europe/Istanbul")).toEqual({
    today: "2027-02-01", weekday: "Monday", lastWeek: { from: "2027-01-25", to: "2027-01-31" }, thisWeek: { from: "2027-02-01", to: "2027-02-07" }, nextWeek: { from: "2027-02-08", to: "2027-02-14" },
    lastMonth: { from: "2027-01-01", to: "2027-01-31" }, thisMonth: { from: "2027-02-01", to: "2027-02-28" },
  });
  expect(calendar(now, "Europe/London")).toMatchObject({ today: "2027-01-31", weekday: "Sunday", lastWeek: { from: "2027-01-18" }, lastMonth: { from: "2026-12-01", to: "2026-12-31" } });
  expect(dayStart("2026-10-31", "Europe/Istanbul", 1).toISOString()).toBe("2026-10-31T21:00:00.000Z");
});
