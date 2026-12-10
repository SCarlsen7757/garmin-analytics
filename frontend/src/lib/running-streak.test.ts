import { expect, test } from "vitest";
import { runningStreak, weekStart } from "./running-streak";

test("weekly streaks cross year boundaries and allow an unfinished current week", () => {
  const points = [
    { date: "2025-12-15", value: 0 },
    { date: "2025-12-22", value: 2 },
    { date: "2025-12-29", value: 1 },
    { date: "2026-01-05", value: null },
  ];
  expect(weekStart("2026-01-04")).toBe("2025-12-29");
  expect(runningStreak(points, "2026-01-06")).toBe(2);
  expect(
    runningStreak([...points.slice(0, 3), { date: "2026-01-05", value: 1 }], "2026-01-06"),
  ).toBe(3);
  expect(runningStreak(points, "2026-01-12")).toBe(0);
  expect(runningStreak([], "2026-01-06")).toBe(0);
});
