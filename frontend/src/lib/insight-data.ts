// Layout helpers for insight charts. The insights themselves come from /api/insights.
import type { Schema } from "./api";

// The API's readings and pairs, loosened where charts also build their own: a reading may lack its value and
// count, and a run's pair carries the run's name.
export type Reading = Pick<Schema<"Point">, "date"> & Partial<Pick<Schema<"Point">, "value">>;
export type Pair = Schema<"DailyPair"> & { name?: string };

// Pack in screen space, retaining the original distance and input order.
export function beeswarmOffsets(
  values: number[],
  width: number,
  maxDistance: number,
  spacing = 10,
) {
  const offsets = Array<number>(values.length).fill(NaN);
  const sorted = values
    .map((distance, index) => ({ distance, index }))
    .filter((p) => Number.isFinite(p.distance) && p.distance > 0)
    .sort((a, b) => a.distance - b.distance || a.index - b.index);
  let neighbors: { x: number; row: number }[] = [];
  for (const point of sorted) {
    const x = (point.distance / maxDistance) * Math.max(1, width);
    neighbors = neighbors.filter((p) => x - p.x < spacing);
    const occupied = new Set(neighbors.map((p) => p.row));
    let row = 0,
      step = 0;
    while (occupied.has(row)) {
      step++;
      row = (step % 2 ? 1 : -1) * Math.ceil(step / 2);
    }
    offsets[point.index] = row * spacing;
    neighbors.push({ x, row });
  }
  return offsets;
}
