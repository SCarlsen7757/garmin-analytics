import { expect, test } from "vitest";
import {
  comparisonDates,
  distribution,
  pairReadings,
  beeswarmOffsets,
  sleepWindows,
  runPacePairs,
  weeklyRhythm,
  runStartWindows,
  sleepComposition,
  stressBeforeSleep,
  weeklyHealth,
  rollingMean,
  pairNextDay,
  weekdayAverage,
  calorieSplit,
} from "./insight-data";
import { shift } from "./dates";

test("stress pairs with the next sleep date across month and year boundaries", () => {
  expect(
    stressBeforeSleep(
      [
        { date: "2025-12-31", value: 0 },
        { date: "2026-01-31", value: 50 },
        { date: "2026-02-01", value: null },
        { date: "2026-02-02", value: 30 },
      ],
      [
        { date: "2026-01-01", value: 0 },
        { date: "2026-02-01", value: 0.5 },
        { date: "2026-02-02", value: 1 },
        { date: "2026-02-03", value: null },
      ],
    ),
  ).toEqual([
    { date: "2025-12-31", sleepDate: "2026-01-01", x: 0, y: 0 },
    { date: "2026-01-31", sleepDate: "2026-02-01", x: 50, y: 30 },
  ]);
});

test("daily radars use complete nights and paired weekday readings", () => {
  const readings = (values: (number | null)[]) =>
    values.map((value, i) => ({ date: shift("2026-10-26", i), value }));
  const sleep = sleepComposition([
    readings([4, 2, 3]),
    readings([2, 1, null]),
    readings([1, 1, 1]),
    readings([1, 0, 0]),
  ]);
  expect(sleep.count).toBe(2);
  expect(sleep.shares).toEqual([50, 25, 18.75, 6.25]);
  expect(sleep.hours).toEqual([3, 1.5, 1, 0.5]);
  expect(sleepComposition([readings([0]), readings([0]), readings([0]), readings([0])]).count).toBe(
    0,
  );
  const health = weeklyHealth(readings([0, null, 40, 101]), readings([80, 60, 0, 70]));
  expect(health).toEqual([
    { name: "Monday", count: 1, stress: 0, battery: 80 },
    { name: "Wednesday", count: 1, stress: 40, battery: 0 },
  ]);
});

test("health trend helpers smooth without inventing readings", () => {
  const days = ["2026-03-01", "2026-03-02", "2026-03-03", "2026-03-04", "2026-03-05"];
  const rolling = rollingMean(
    days.map((date, i) => ({ date, value: [50, null, 60, 70, null][i] })),
    7,
    3,
  );
  expect(rolling.map((p) => p.value)).toEqual([null, null, null, 60, 60]);
  expect(
    pairNextDay(
      [
        { date: "2026-02-28", value: 30 },
        { date: "2026-03-02", value: 40 },
      ],
      [
        { date: "2026-03-01", value: 80 },
        { date: "2026-03-03", value: null },
      ],
    ),
  ).toEqual([{ date: "2026-02-28", nextDate: "2026-03-01", x: 30, y: 80 }]);
  const weekdays = weekdayAverage([
    { date: "2026-03-02", value: 8000 }, // Monday
    { date: "2026-03-09", value: 10000 }, // Monday
    { date: "2026-03-03", value: null },
  ]);
  expect(weekdays[0]).toEqual({ name: "Mon", count: 2, mean: 9000 });
  expect(weekdays[1].mean).toBeNull();
});

test("calorie split estimates sleep from resting burn and keeps the parts adding up", () => {
  const day = (date: string, value: number | null) => ({ date, value });
  const split = calorieSplit(
    [day("2026-03-01", 2400), day("2026-03-02", 2600), day("2026-03-03", null)],
    [day("2026-03-01", 1800), day("2026-03-02", 1800), day("2026-03-03", 1800)],
    [day("2026-03-01", 8), day("2026-03-02", 8), day("2026-03-03", 8)],
    [day("2026-03-02", 400)],
  );
  expect(split.count).toBe(2);
  // Sleep is 600 both days, and day two moves a 400 kcal run out of daily living (1800 and 1600).
  expect(split.kcal).toEqual([600, 1700, 200]);
  expect(split.shares.reduce((a, b) => a + b, 0)).toBeCloseTo(100);
  expect(calorieSplit([day("2026-03-01", 2400)], [], [], []).count).toBe(0);
});

test("insight calculations align dates, preserve missingness, and handle midnight and leap years", () => {
  const runsAt = [
    { startedAt: "2026-07-01T06:00:00Z" }, // 08:00 during daylight saving.
    { startedAt: "2026-01-01T06:00:00Z" }, // 07:00 during winter.
    { startedAt: "2026-07-01T22:00:00Z" }, // Midnight the next local day.
    { startedAt: "invalid" },
  ];
  const starts = runStartWindows(runsAt, "Europe/Copenhagen");
  expect(starts.map((window) => window.count)).toEqual([1, 1, 1, 0, 0, 0]);
  expect(starts.reduce((sum, window) => sum + window.share, 0)).toBeCloseTo(100);
  expect(runStartWindows(runsAt, "UTC").map((window) => window.count)).toEqual([0, 2, 0, 0, 0, 1]);
  const rhythm = weeklyRhythm([
    { date: "2026-10-26", durationSeconds: 1800 },
    { date: "2026-10-26", durationSeconds: 1800 },
    { date: "2026-10-25", durationSeconds: 3600 },
    { date: "2026-10-27", durationSeconds: 0 },
    { date: "invalid", durationSeconds: 1000 },
  ]);
  expect(rhythm[0]).toEqual({ name: "Monday", seconds: 3600, runs: 2, share: 50 });
  expect(rhythm[6].share).toBe(50);
  expect(rhythm.reduce((sum, day) => sum + day.share, 0)).toBe(100);
  expect(weeklyRhythm([]).every((day) => day.share === 0)).toBeTruthy();
  const runs = [
    { date: "2026-10-01", name: "Flat", distanceKm: 5, pace: 6, elevationM: 0 },
    { date: "2026-10-02", name: "Hills", distanceKm: 10, pace: 7, elevationM: 150 },
    { date: "2026-10-03", name: "Unknown ascent", distanceKm: 8, pace: 6, elevationM: null },
    { date: "2026-10-04", name: "Invalid", distanceKm: 0, pace: 6, elevationM: 20 },
  ];
  expect(runPacePairs(runs, "climbing").map((p) => [p.x, p.y])).toEqual([
    [0, 6],
    [15, 7],
  ]);
  expect(runPacePairs(runs, "distance").map((p) => p.x)).toEqual([5, 10, 8]);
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
  const first = [
    { date: "2026-10-01", value: 10 },
    { date: "2026-10-02", value: null },
    { date: "2026-10-03", value: 0 },
  ];
  const second = [
    { date: "2026-10-03", value: 20 },
    { date: "2026-10-01", value: 30 },
    { date: "2026-10-02", value: 40 },
  ];
  expect(pairReadings(first, second)).toEqual([
    { date: "2026-10-01", x: 10, y: 30 },
    { date: "2026-10-03", x: 0, y: 20 },
  ]);
  const bed = [
    { date: "2026-10-01", value: 11.5 },
    { date: "2026-10-02", value: 13 },
  ];
  const wake = [
    { date: "2026-10-01", value: 7 },
    { date: "2026-10-02", value: 8 },
  ];
  expect(sleepWindows(bed, wake)).toEqual([
    { date: "2026-10-01", start: 23.5, end: 31 },
    { date: "2026-10-02", start: 25, end: 32 },
  ]);
  const bins = distribution([null, 0, 5, 10, NaN], [0, 10]);
  expect(bins.reduce((sum, b) => sum + b.current, 0)).toBe(3);
  expect(bins.reduce((sum, b) => sum + b.previous, 0)).toBe(2);
  expect(distribution([7, 7, null], []).reduce((sum, b) => sum + b.current, 0)).toBe(2);
  expect(distribution([null], [])).toEqual([]);
  expect(comparisonDates("2024-02-29", "2024-03-02", "year")).toEqual({
    from: "2023-02-28",
    to: "2023-03-02",
  });
  expect(comparisonDates("2026-10-01", "2026-10-07", "previous")).toEqual({
    from: "2026-09-24",
    to: "2026-09-30",
  });
});
