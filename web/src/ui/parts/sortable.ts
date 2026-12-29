import { combine } from "@atlaskit/pragmatic-drag-and-drop/utils/combine";
import { draggable, dropTargetForElements } from "@atlaskit/pragmatic-drag-and-drop/adapter/element-adapter";
import { attachClosestEdge } from "@atlaskit/pragmatic-drag-and-drop-hitbox/closest-edge/attach-closest-edge";
import { extractClosestEdge } from "@atlaskit/pragmatic-drag-and-drop-hitbox/closest-edge/extract-closest-edge";
import type { Edge } from "@atlaskit/pragmatic-drag-and-drop-hitbox/types";
import { useEffect, useRef, useState } from "react";

/** One item of an ordered list that can be picked up and dropped above, below or beside its siblings. */
export function useSortable<E extends HTMLElement = HTMLElement>({ type, id, axis = "y", handle, disabled }: { type: string; id: string; axis?: "x" | "y"; handle?: React.RefObject<HTMLElement | null>; disabled?: boolean }) {
  const ref = useRef<E>(null);
  const [edge, setEdge] = useState<Edge | null>(null);
  const [dragging, setDragging] = useState(false);
  useEffect(() => {
    const element = ref.current;
    if (!element || disabled) return;
    return combine(
      draggable({ element, dragHandle: handle?.current ?? undefined, getInitialData: () => ({ type, id }), onDragStart: () => setDragging(true), onDrop: () => setDragging(false) }),
      dropTargetForElements({
        element, getIsSticky: () => true, canDrop: ({ source }) => source.data.type === type,
        getData: ({ input }) => attachClosestEdge({ type, id }, { element, input, allowedEdges: axis === "y" ? ["top", "bottom"] : ["left", "right"] }),
        onDrag: ({ self, source }) => setEdge(source.data.id === id ? null : extractClosestEdge(self.data)),
        onDragLeave: () => setEdge(null), onDrop: () => setEdge(null),
      }),
    );
  }, [type, id, axis, disabled]);
  return { ref, edge, dragging };
}

type Drop = { source: { data: Record<string | symbol, unknown> }; location: { current: { dropTargets: { data: Record<string | symbol, unknown> }[] } } };
/** Turns a drop into "sit above this one"; null means the end. Undefined when it was not dropped on such an item. */
export function dropBefore({ source, location }: Drop, type: string, order: string[]): string | null | undefined {
  const target = location.current.dropTargets.find((item) => item.data.type === type);
  if (!target) return undefined;
  const id = target.data.id as string;
  // Let go where it was picked up: nothing moves.
  if (id === source.data.id) return id;
  const edge = extractClosestEdge(target.data);
  if (edge === "top" || edge === "left") return id;
  const rest = order.filter((item) => item !== source.data.id);
  const at = rest.indexOf(id);
  return at < 0 ? null : rest[at + 1] ?? null;
}
