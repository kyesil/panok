import { generateKeyBetween, generateNKeysBetween } from "fractional-indexing";
import { AppError } from "../errors";

type Row = { id: string; position: string };

/** `rows` must be in position order and must not contain the item being placed. `beforeId` null means the end. */
export function positionBefore(rows: Row[], beforeId: string | null | undefined) {
  if (!beforeId) return generateKeyBetween(rows.at(-1)?.position ?? null, null);
  const index = rows.findIndex((row) => row.id === beforeId);
  if (index < 0) throw new AppError("conflict", "The neighbour moved");
  return generateKeyBetween(rows[index - 1]?.position ?? null, rows[index].position);
}

export const initialPositions = (count: number) => generateNKeysBetween(null, null, count);
