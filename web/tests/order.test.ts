import { attachClosestEdge } from "@atlaskit/pragmatic-drag-and-drop-hitbox/closest-edge/attach-closest-edge";
import { expect, it } from "vitest";
import { dropBefore } from "../src/ui/parts/sortable";

const order = ["a", "b", "c"];
/** Drops `source` on the given half of `target`. */
function drop(source: string, target: string | null, edge: "top" | "bottom" | "left" | "right" = "top") {
  const rect = { left: 0, top: 0, right: 100, bottom: 100, width: 100, height: 100, x: 0, y: 0 };
  const at = { top: [50, 1], bottom: [50, 99], left: [1, 50], right: [99, 50] }[edge];
  const data = target ? attachClosestEdge({ type: "card", id: target }, { element: { getBoundingClientRect: () => rect } as unknown as Element, input: { clientX: at[0], clientY: at[1] } as never, allowedEdges: edge === "top" || edge === "bottom" ? ["top", "bottom"] : ["left", "right"] }) : {};
  return dropBefore({ source: { data: { type: "card", id: source } }, location: { current: { dropTargets: target ? [{ data }] : [] } } }, "card", order);
}

it("puts an item above or below the one it was dropped on", () => {
  expect([drop("a", "c", "top"), drop("a", "b", "bottom"), drop("a", "c", "bottom"), drop("c", "a", "top"), drop("c", "a", "right")]).toEqual(["c", "c", null, "a", "b"]);
});
it("changes nothing when an item is let go where it was picked up", () => {
  for (const id of order) for (const edge of ["top", "bottom", "left", "right"] as const) expect(drop(id, id, edge)).toBe(id);
});
it("goes to the end when the neighbour has left the list meanwhile, and nowhere without a target", () => {
  expect(drop("a", "gone", "bottom")).toBeNull();
  expect(drop("a", null)).toBeUndefined();
});
