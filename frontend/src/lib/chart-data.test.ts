import { expect, test } from "vitest";
import { barSpacing, completeStacks, gapSegments } from "./chart-data";

test("bar spacing keeps narrow grouped bars compact", () => {
  expect(barSpacing(280, 14, 2).barCategoryGap).toBeCloseTo(3.6);
  expect(barSpacing(1200, 4, 1).barCategoryGap).toBe(20);
  expect(barSpacing(280, 1, 2).barGap).toBeLessThanOrEqual(4 / 114.8);
});

test("sleep stacks hide incomplete nights without hiding complete comparison nights", () => {
  const points = (values: (number | null)[]) =>
    values.map((value, i) => ({ date: `2026-10-0${i + 1}`, value }));
  const input = [
    { points: points([4, 0, 4]) },
    { points: points([1, 1, null]) },
    { points: points([2, 2, 2]) },
    { comparison: true, points: points([4, 4, 4]) },
    { comparison: true, points: points([1, 1, 1]) },
    { comparison: true, points: points([2, 2, 2]) },
  ];
  const output = completeStacks(input);
  expect(output.slice(0, 3).map((s) => s.points[2].value)).toEqual([null, null, null]);
  expect(output[0].points[1].value).toBe(0);
  expect(output.slice(3).map((s) => s.points[2].value)).toEqual([4, 1, 2]);
  expect(input[0].points[2].value).toBe(4);
});

test("gap connectors preserve nulls and only bridge bounded missing spans", () => {
  const values = [null, 0, null, null, 8, 9, null, 3, null];
  const gaps = gapSegments(values);
  expect(gaps.map(({ from, to }) => [from, to])).toEqual([
    [1, 4],
    [5, 7],
  ]);
  expect(gaps[0].data).toEqual([null, 0, null, null, 8, null, null, null, null]);
  expect(gaps[1].data).toEqual([null, null, null, null, null, 9, null, 3, null]);
  expect(values).toEqual([null, 0, null, null, 8, 9, null, 3, null]);
  expect(gapSegments([null, null])).toEqual([]);
  expect(gapSegments([null, 1, 2, null])).toEqual([]);
});
