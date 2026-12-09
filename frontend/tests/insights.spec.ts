import { test, expect, type Page } from "@playwright/test";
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
} from "../src/lib/insight-data";
import { shift } from "../src/lib/dates";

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

async function fixtures(page: Page) {
  const requests: URLSearchParams[] = [];
  const definitions: Record<string, [string, string, number]> = {
    bedtime: ["Bedtime", "h after noon", 11.5],
    wakeTime: ["Wake time", "hour of day", 7],
    sleep: ["Sleep duration", "h", 7.5],
    light: ["Light sleep", "h", 4],
    deep: ["Deep sleep", "h", 1.5],
    rem: ["REM sleep", "h", 2],
    hrv: ["HRV", "ms", 55],
    stress: ["Stress", "score", 35],
    bodyBattery: ["Body Battery", "score", 80],
    distance: ["Running distance", "km", 10],
    runs: ["Run frequency", "runs", 2],
    pace: ["Running pace", "min/km", 6],
    runHr: ["Running HR", "bpm", 145],
    steps: ["Steps", "steps", 8000],
    sleepScore: ["Sleep score", "score", 78],
  };
  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url()),
      q = url.searchParams;
    if (url.pathname === "/api/config") return route.fulfill({ json: { timeZone: "UTC" } });
    if (url.pathname === "/api/sync")
      return route.fulfill({
        json: {
          configured: true,
          busy: false,
          capabilities: [],
          error: null,
          lastSuccess: "2026-10-27T08:00:00Z",
        },
      });
    if (url.pathname === "/api/overview")
      return route.fulfill({
        json: {
          today: "2026-10-27",
          earliestDate: "2025-01-01",
          latest: {},
          last7DaysDistanceKm: 30,
          last7DaysRuns: 3,
          last7DaysDurationSeconds: 10000,
        },
      });
    if (url.pathname === "/api/activities") {
      requests.push(q);
      const offset = Number(q.get("offset") ?? 0),
        limit = Number(q.get("limit") ?? 25);
      const items = Array.from({ length: Math.min(limit, Math.max(0, 101 - offset)) }, (_, i) => ({
        id: offset + i + 1,
        name: `Run ${offset + i + 1}`,
        date: q.get("from") ?? "2026-10-01",
        startedAt: "2026-10-01T08:00:00Z",
        distanceKm: 3 + ((offset + i) % 15),
        durationSeconds: 1800,
        pace: 5 + ((offset + i) % 20) / 10,
        averageHr: (offset + i) % 9 ? 130 + ((offset + i) % 35) : null,
        elevationM: 30,
        detailStatus: "available",
      }));
      return route.fulfill({ json: { items, total: 101, offset, limit } });
    }
    if (url.pathname === "/api/series") {
      requests.push(q);
      const from = q.get("from")!,
        to = q.get("to")!;
      const comparison = comparisonDates(from, to, q.get("comparison") ?? "none");
      const count = Math.floor((new Date(to).getTime() - new Date(from).getTime()) / 86400000) + 1;
      const series = q
        .get("metrics")!
        .split(",")
        .map((id) => {
          const [label, unit, base] = definitions[id] ?? [id, "", 1];
          const points = (start: string) =>
            Array.from({ length: count }, (_, i) => ({
              date: shift(start, i),
              value: i % 7 === 0 ? null : base + (i % 5) / 10,
              observations: 1,
            }));
          return {
            metric: { id, label, unit },
            points: points(from),
            comparison: comparison ? points(comparison.from) : [],
          };
        });
      return route.fulfill({
        json: {
          from,
          to,
          bucket: q.get("bucket"),
          comparisonFrom: comparison?.from ?? null,
          comparisonTo: comparison?.to ?? null,
          series,
        },
      });
    }
    return route.fulfill({ status: 404, json: {} });
  });
  return requests;
}

test("insights render across pages with pagination, comparisons, and mobile layouts", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.emulateMedia({ reducedMotion: "reduce" });
  const requests = await fixtures(page);
  for (const route of ["running", "sleep", "health"]) {
    const count = route === "running" ? 6 : 5;
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto(`/${route}`);
    await expect(page.locator(".insight-panel canvas")).toHaveCount(count);
    if (route === "sleep") {
      const panels = page.locator(".insight-panel");
      await expect(panels.nth(0)).toContainText("Sleep windows");
      await expect(panels.nth(1)).toContainText("Sleep duration by weekday");
      await expect(panels.nth(2)).toContainText("Sleep stage composition");
      await expect(panels.nth(3)).toContainText("Daytime stress vs following sleep");
      const bounds = await panels.evaluateAll((nodes) =>
        nodes.map((node) => {
          const { top, height } = node.getBoundingClientRect();
          return { top, height };
        }),
      );
      expect(bounds[0].top).toBe(bounds[1].top);
      expect(bounds[2].top).toBe(bounds[3].top);
      expect(bounds[0].height).toBeGreaterThan(bounds[2].height);
    }
    if (route === "running") {
      await expect(
        page.getByRole("heading", { name: "Run length spread", exact: true }),
      ).toHaveCount(1);
      await expect(
        page.getByRole("heading", { name: "Your longest runs", exact: true }),
      ).toHaveCount(0);
      await expect(page.getByRole("heading", { name: "Run distances", exact: true })).toHaveCount(
        0,
      );
      const scatter = page.getByRole("figure", { name: "Pace vs heart rate chart", exact: true });
      await expect(scatter).toHaveAccessibleDescription(/101 points.*12 missing/i);
      await expect(scatter.locator(".chart-canvas")).not.toHaveAttribute("aria-label", /.+/);
      const starts = page.getByRole("figure", { name: "When you start running chart" });
      await expect(starts).toHaveAccessibleDescription(/four-hour start windows in UTC/);
      await starts.getByText("Show data as table").click();
      await expect(
        starts.getByRole("columnheader", { name: "Start time (UTC, hours)" }),
      ).toBeVisible();
      await expect(starts.getByRole("row", { name: "08–12 101 100" })).toBeVisible();
      await starts.getByText("Show data as table").click();
    }
    if (route === "running")
      expect(
        requests.some((q) => q.get("limit") === "100" && q.get("offset") === "100"),
      ).toBeTruthy();
    await expect(page.getByLabel("Comparison", { exact: true })).toHaveCount(0);
    await expect(page.locator(".insight-panel canvas")).toHaveCount(count);
    await expect(page.locator(".insight-panel .chart-loading")).toHaveCount(0);
    for (let i = 0; i < count; i++)
      await page
        .locator(".insight-panel")
        .nth(i)
        .screenshot({ path: `test-results/insight-${route}-${i}-desktop.png` });
    await page.setViewportSize({ width: 390, height: 844 });
    const collapse = page.getByRole("button", { name: "Collapse sidebar", exact: true });
    await expect(collapse).toHaveAttribute("aria-expanded", "false");
    for (let i = 0; i < count; i++)
      await page
        .locator(".insight-panel")
        .nth(i)
        .screenshot({ path: `test-results/insight-${route}-${i}-mobile.png` });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    ).toBeTruthy();
  }
  expect(
    requests.some((q) => q.get("metrics") === "bedtime,wakeTime" && q.get("bucket") === "day"),
  ).toBeTruthy();
  expect(
    requests.some((q) => q.get("metrics") === "hrv,restingHr" && q.get("bucket") === "day"),
  ).toBeTruthy();
  expect(errors).toEqual([]);
});

test("new insights show empty and retry states without fabricating data", async ({ page }) => {
  await fixtures(page);
  let fail = false;
  await page.route("**/api/series?**", (route) => {
    const q = new URL(route.request().url()).searchParams;
    if (q.get("bucket") !== "day") return route.fallback();
    if (fail) return route.fulfill({ status: 503, json: {} });
    return route.fulfill({
      json: {
        from: q.get("from"),
        to: q.get("to"),
        bucket: "day",
        comparisonFrom: null,
        comparisonTo: null,
        series: [],
      },
    });
  });
  await page.goto("/health");
  await expect(page.locator(".insight-panel .chart-empty")).toHaveCount(5);
  await expect(page.locator(".insight-panel canvas")).toHaveCount(0);
  fail = true;
  await page.reload();
  await expect(page.locator(".insight-panel [role=alert]")).toHaveCount(5);
  fail = false;
  await page.locator(".insight-panel").first().getByRole("button", { name: "Retry" }).click();
  await expect(page.locator(".insight-panel [role=alert]")).toHaveCount(0);
});

test("health opens with a walking calendar of daily steps", async ({ page }) => {
  const requests = await fixtures(page);
  await page.goto("/health");
  const calendar = page.locator(".running-calendar");
  await expect(calendar.getByRole("heading", { name: "Walking calendar" })).toBeVisible();
  await expect(page.locator(".running-calendar")).toHaveCount(1);
  // The selected range lives in the header, and the pages carry no range or boundary disclaimer.
  await expect(page.locator(".filter-bar .filter-range")).toContainText("–");
  await expect(page.getByText("Missing readings remain gaps")).toHaveCount(0);
  await page.goto("/running");
  await expect(page.locator(".filter-bar .filter-range")).toContainText("–");
  await expect(page.getByText("Boundary periods may be partial")).toHaveCount(0);
  await page.goto("/health");
  await expect(calendar.locator(".calendar-day").first()).toBeVisible();
  expect(await calendar.locator(".calendar-day").count()).toBeGreaterThanOrEqual(365);
  const day = calendar.getByRole("button", { name: /^\d+ \w+ 2026: 8,000 steps$/ }).first();
  await day.click();
  await expect(calendar.getByRole("status")).toContainText("8,000 steps");
  await expect(calendar.getByRole("button", { name: /No steps recorded$/ }).first()).toBeAttached();
  expect(
    requests.some(
      (q) =>
        q.get("metrics") === "steps" && q.get("bucket") === "day" && q.get("comparison") === "none",
    ),
  ).toBeTruthy();
  // The calendar sits above the date-range charts.
  const calendarTop = (await calendar.boundingBox())!.y;
  const firstChart = (await page.locator(".chart-panel").first().boundingBox())!.y;
  expect(calendarTop).toBeLessThan(firstChart);
});

test("sleep opens with a calendar of sleep score bands", async ({ page }) => {
  const requests = await fixtures(page);
  await page.goto("/sleep");
  const calendar = page.locator(".running-calendar");
  await expect(calendar.getByRole("heading", { name: "Sleep calendar" })).toBeVisible();
  await expect(page.locator(".running-calendar")).toHaveCount(1);
  await calendar
    .getByRole("button", { name: /^\d+ \w+ 2026: Score 78 \(fair\)$/ })
    .first()
    .click();
  await expect(calendar.getByRole("status")).toContainText("Score 78 (fair)");
  await expect(calendar.getByRole("button", { name: /No sleep score$/ }).first()).toBeAttached();
  await expect(calendar.locator(".calendar-key")).toHaveCount(0);
  expect(
    requests.some(
      (q) =>
        q.get("metrics") === "sleepScore" &&
        q.get("bucket") === "day" &&
        q.get("comparison") === "none",
    ),
  ).toBeTruthy();
});

test("the sync button stays beside the title on medium widths", async ({ page }) => {
  await fixtures(page);
  await page.setViewportSize({ width: 1000, height: 800 });
  await page.goto("/health");
  const title = page.getByRole("heading", { name: "Health", exact: true });
  const button = page.getByRole("button", { name: "Sync now" });
  await expect(button).toBeVisible();
  const [t, b] = [(await title.boundingBox())!, (await button.boundingBox())!];
  expect(Math.abs(t.y + t.height / 2 - (b.y + b.height / 2))).toBeLessThan(30);
});

test("running separates volume and trends and uses only the selected period", async ({ page }) => {
  const requests = await fixtures(page);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/running");
  await expect(page.getByLabel("Date range")).toHaveValue("quarter");
  await expect(page.getByLabel("Group by")).toHaveValue("week");
  await expect(page.locator(".insight-panel canvas")).toHaveCount(6);
  const volume = page.getByRole("region", { name: "Training volume", exact: true });
  const trends = page.getByRole("region", { name: "Pace & heart rate", exact: true });
  await expect(volume.locator("canvas")).toHaveCount(4);
  await expect(trends.locator("canvas")).toHaveCount(2);
  await expect(trends.getByRole("heading", { name: "Average pace", exact: true })).toHaveCount(1);
  await expect(
    trends.getByRole("heading", { name: "Average heart rate", exact: true }),
  ).toHaveCount(1);
  await expect(
    page.getByRole("heading", { name: "Distance & consistency", exact: true }),
  ).toHaveCount(0);
  await expect(page.getByLabel("Comparison", { exact: true })).toHaveCount(0);
  await expect(page.locator(".chart-footnote")).toHaveCount(0);
  await page.getByLabel("Group by").selectOption("month");
  await expect(volume.getByText("Monthly total distance", { exact: true })).toBeVisible();
  await expect(trends.getByText("Monthly time-weighted heart rate", { exact: true })).toBeVisible();
  await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
  for (const id of ["distance", "runs", "duration", "elevation", "pace", "runHr"])
    expect(
      requests.some(
        (q) =>
          q.get("metrics") === id && q.get("bucket") === "month" && q.get("comparison") === "none",
      ),
    ).toBeTruthy();
  expect(
    requests.some((q) => ["distance,runs", "pace,runHr"].includes(q.get("metrics") ?? "")),
  ).toBeFalsy();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole("button", { name: "Collapse sidebar", exact: true })).toHaveAttribute(
    "aria-expanded",
    "false",
  );
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  ).toBeTruthy();
  expect(errors).toEqual([]);
  // Navigation preserves the current-period-only behavior.
  await page.getByRole("link", { name: "Sleep", exact: true }).click();
  await expect(page.getByLabel("Comparison", { exact: true })).toHaveCount(0);
  requests.length = 0;
  await page.getByRole("link", { name: "Running", exact: true }).click();
  await expect(page.getByLabel("Comparison", { exact: true })).toHaveCount(0);
  await expect(volume.locator("canvas")).toHaveCount(4);
  expect(
    requests.filter((q) => q.has("metrics")).every((q) => q.get("comparison") === "none"),
  ).toBeTruthy();
});

test("sleep and health split scales and keep nightly composition daily", async ({ page }) => {
  const requests = await fixtures(page);
  await page.goto("/sleep");
  await expect(page.getByLabel("Date range")).toHaveValue("quarter");
  await expect(page.getByLabel("Group by")).toHaveValue("day");
  await expect(page.getByRole("region", { name: "Sleep over time" }).locator("canvas")).toHaveCount(
    2,
  );
  await expect(page.getByRole("heading", { name: "Bedtime & wake time", exact: true })).toHaveCount(
    0,
  );
  await page.getByLabel("Group by").selectOption("month");
  await expect(page.getByText("Monthly mean of available observations").first()).toBeVisible();
  await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
  expect(
    requests.some((q) => q.get("metrics") === "sleep" && q.get("bucket") === "month"),
  ).toBeTruthy();
  expect(
    requests
      .filter((q) =>
        ["light,deep", "rem", "awake", "bedtime,wakeTime"].includes(q.get("metrics") ?? ""),
      )
      .every((q) => q.get("bucket") === "day"),
  ).toBeTruthy();
  await page.goto("/health");
  await expect(page.getByRole("region", { name: "Recovery trends" }).locator("canvas")).toHaveCount(
    2,
  );
  await expect(page.getByRole("region", { name: "Stress & energy" }).locator("canvas")).toHaveCount(
    2,
  );
  await page.getByLabel("Group by").selectOption("week");
  await expect(page.getByText("Weekly total steps", { exact: true })).toBeVisible();
  await expect(page.getByText("Weekly mean of daily peaks", { exact: true })).toBeVisible();
  await expect(page.getByLabel("Comparison", { exact: true })).toHaveCount(0);
});
