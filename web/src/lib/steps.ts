/**
 * What one person does to a card within a short while is one line in its history. This keeps that line true:
 * it holds the net result, so a card moved twice went once, and what was undone did not happen. Pure: safe on client and server.
 */
type Data = Record<string, any>;
export type Step = { type: string; data: Data };

/** The first is what the line is called; the others stand beside it in `also`, where an older app overlooks them. */
const ORDER = [
  "card.created", "card.completed", "card.reopened", "card.moved", "card.archived", "card.restored", "comment.added", "comment.removed", "card.assigned", "card.unassigned",
  "card.due", "card.organization", "card.renamed", "card.described", "subtask.added", "subtask.done", "subtask.undone", "file.added", "file.removed",
];
const rank = (step: Step) => { const at = ORDER.indexOf(step.type); return at < 0 ? ORDER.length : at; };

/** What someone looks for in the history, and which steps answer to it. Together they are every step there is. */
export const EVENT_KINDS = {
  created: ["card.created"], moved: ["card.moved", "card.completed", "card.reopened"], comment: ["comment.added", "comment.removed"], people: ["card.assigned", "card.unassigned"],
  subtask: ["subtask.added", "subtask.done", "subtask.undone"], file: ["file.added", "file.removed"],
  card: ["card.renamed", "card.described", "card.due", "card.organization", "card.archived", "card.restored"],
} as const;
export type EventKind = keyof typeof EVENT_KINDS;

export function stepsOf(type: string, data: Data): Step[] {
  const { also, ...own } = data;
  return [{ type, data: own }, ...(Array.isArray(also) ? (also as Step[]) : [])];
}
/** The steps as they are stored. There must be at least one. */
export function lineOf(steps: Step[]): Step {
  const [first, ...also] = [...steps].sort((a, b) => rank(a) - rank(b));
  return { type: first!.type, data: also.length ? { ...first!.data, also } : first!.data };
}

export const isMove = (type: string) => type === "card.moved" || type === "card.completed" || type === "card.reopened";
export const moveType = (from: string, to: string) => (to === "done" && from !== "done" ? "card.completed" : from !== "normal" && to === "normal" ? "card.reopened" : "card.moved");
const OPPOSITE: Record<string, string> = {
  "card.archived": "card.restored", "card.restored": "card.archived", "subtask.done": "subtask.undone", "subtask.undone": "subtask.done", "file.removed": "file.added",
};
const sameDate = (a: Data, b: Data) => a.dueAt === b.dueAt && (!a.dueAt || !!a.hasTime === !!b.hasTime);

/** What the line says once `next` has happened too. Empty when everything has been undone. */
export function addStep(steps: Step[], next: Step): Step[] {
  const { type, data } = next;
  const without = (gone?: Step) => steps.filter((step) => step !== gone);
  const same = (match: (step: Step) => boolean = () => true) => steps.find((step) => step.type === type && match(step));

  if (isMove(type)) {
    const before = steps.find((step) => isMove(step.type));
    if (!before) return [...steps, next];
    const { from, fromName, fromKind } = before.data;
    return from === data.to ? without(before) : [...without(before), { type: moveType(fromKind, data.toKind), data: { ...data, from, fromName, fromKind } }];
  }
  const created = steps.find((step) => step.type === "card.created");
  if (created && type === "card.renamed") return [...without(created), { type: created.type, data: { ...created.data, title: data.to } }];
  if (created && type === "card.described") return steps;

  if (type === "card.assigned" || type === "card.unassigned") {
    if (data.subtaskId) {
      const before = steps.find((step) => step.data.subtaskId === data.subtaskId);
      const was = before ? before.data.was : data.was;
      return !data.ids.length || data.ids[0] === was ? without(before) : [...without(before), { type, data: { ...data, was } }];
    }
    // Person by person: who was put on and taken off again was never there.
    let result = steps;
    (data.ids as string[]).forEach((id, index) => {
      const other = type === "card.assigned" ? "card.unassigned" : "card.assigned";
      const list = (kind: string) => result.find((step) => step.type === kind && !step.data.subtaskId);
      const put = (kind: string, pairs: [string, string][]) => { const old = list(kind); result = [...result.filter((step) => step !== old), ...(pairs.length ? [{ type: kind, data: { ids: pairs.map(([key]) => key), names: pairs.map(([, name]) => name) } }] : [])]; };
      const pairs = (step?: Step) => ((step?.data.ids ?? []) as string[]).map((key, at): [string, string] => [key, step!.data.names[at]]);
      const undone = pairs(list(other));
      if (undone.some(([key]) => key === id)) put(other, undone.filter(([key]) => key !== id));
      else put(type, [...pairs(list(type)).filter(([key]) => key !== id), [id, data.names[index]]]);
    });
    return result;
  }
  if (type === "card.due" || type === "card.organization" || type === "card.renamed" || type === "card.described") {
    const before = same();
    const kept: Data = before ? { ...data, was: before.data.was } : data;
    const back = type === "card.due" ? sameDate(kept, kept.was ?? {}) : type === "card.organization" ? kept.id === kept.was : type === "card.renamed" ? kept.to === kept.was : kept.now === kept.was;
    return before && back ? without(before) : [...without(before), { type, data: kept }];
  }
  const opposite = OPPOSITE[type] && steps.find((step) => step.type === OPPOSITE[type] && step.data.id === data.id);
  if (opposite) return without(opposite);
  return [...steps, next];
}
