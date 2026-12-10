import { expect, test } from "vitest";
import { beeswarmOffsets } from "./insight-data";

test("beeswarm offsets are stable and pack runs without overlap", () => {
  const distances = [5, 5, 5.1, 7, 7, 12];
  for (const width of [190, 480]) {
    const offsets = beeswarmOffsets(distances, width, 14);
    expect(offsets).toEqual(beeswarmOffsets(distances, width, 14));
    expect(offsets).toHaveLength(distances.length);
    for (let i = 0; i < distances.length; i++)
      for (let j = i + 1; j < distances.length; j++) {
        const dx = ((distances[i] - distances[j]) / 14) * width;
        expect(Math.hypot(dx, offsets[i] - offsets[j])).toBeGreaterThanOrEqual(10 - 1e-9);
      }
  }
  expect(beeswarmOffsets([], 190, 14)).toEqual([]);
});
