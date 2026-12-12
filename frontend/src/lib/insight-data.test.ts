import { expect, test } from "vitest";
import { beeswarmOffsets, spreadLabel } from "./insight-data";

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

test("spread labels name the week's Monday or the month, even for a partial first bucket", () => {
  // 2026-10-01 is a Thursday, so its week starts on Monday 28 September.
  expect(spreadLabel({ from: "2026-10-01" }, "week")).toBe("28 Sept");
  expect(spreadLabel({ from: "2026-10-05" }, "week")).toBe("5 Oct");
  expect(spreadLabel({ from: "2026-10-14" }, "month")).toBe("Oct 26");
  expect(spreadLabel({ from: "2026-10-14" }, null)).toBe("Whole period");
});
