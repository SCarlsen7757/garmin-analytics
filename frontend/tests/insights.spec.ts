import { test, expect, type Page } from "@playwright/test";
import { shift } from "../src/lib/dates";

// Runs as /api/insights/running describes them, with every tenth heart rate missing.
function runningPeriod(date: string, count: number) {
  const runs = Array.from({ length: count }, (_, i) => ({
    id: i + 1,
    name: `Run ${i + 1}`,
    date,
    distanceKm: 3 + (i % 15),
    pace: 5 + (i % 20) / 10,
    averageHr: i % 9 ? 130 + (i % 35) : null,
    climbPerKm: 30 / (3 + (i % 15)),
  }));
  const pairs = (
    x: (r: (typeof runs)[number]) => number | null,
    y: (r: (typeof runs)[number]) => number | null,
  ) =>
    runs.flatMap((r) =>
      x(r) != null && y(r) != null ? [{ date, name: r.name, x: x(r)!, y: y(r)! }] : [],
    );
  return {
    runs,
    heartRate: pairs(
      (r) => r.pace,
      (r) => r.averageHr,
    ),
    distance: pairs(
      (r) => r.distanceKm,
      (r) => r.pace,
    ),
    climbing: pairs(
      (r) => r.climbPerKm,
      (r) => r.pace,
    ),
  };
}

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
          historyComplete: true,
          capabilities: [],
          backfill: [],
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
    if (url.pathname === "/api/insights/running") {
      requests.push(q);
      const from = q.get("from")!,
        to = q.get("to")!;
      const weekdays = [
        "Monday",
        "Tuesday",
        "Wednesday",
        "Thursday",
        "Friday",
        "Saturday",
        "Sunday",
      ];
      return route.fulfill({
        json: {
          from,
          to,
          timeZone: "UTC",
          period: runningPeriod(from, 101),
          rhythm: weekdays.map((name, i) => ({
            name,
            seconds: i ? 0 : 181800,
            runs: i ? 0 : 101,
            share: i ? 0 : 100,
          })),
          startWindows: ["00–04", "04–08", "08–12", "12–16", "16–20", "20–24"].map((name, i) => ({
            name,
            count: i === 2 ? 101 : 0,
            share: i === 2 ? 100 : 0,
          })),
        },
      });
    }
    if (url.pathname === "/api/insights/sleep" || url.pathname === "/api/insights/health") {
      requests.push(q);
      const sleepPage = url.pathname === "/api/insights/sleep";
      const from = q.get("from")!,
        to = q.get("to")!;
      const count = Math.floor((Date.parse(to) - Date.parse(from)) / 86400000) + 1;
      const ids = sleepPage
        ? ["bedtime", "wakeTime", "sleep", "light", "deep", "rem", "awake", "stress"]
        : [
            "hrv",
            "restingHr",
            "sleep",
            "bodyBattery",
            "stress",
            "steps",
            "calories",
            "caloriesResting",
            "runCalories",
          ];
      // Every seventh day is missing, like the series fixture.
      const points = (start: string, base: number) =>
        Array.from({ length: count }, (_, i) => ({
          date: shift(start, i),
          value: i % 7 === 0 ? null : base + (i % 5) / 10,
          observations: i % 7 === 0 ? 0 : 1,
        }));
      const readings = Object.fromEntries(
        ids.map((id) => {
          const base = definitions[id]?.[2] ?? 1;
          return [id, points(from, base)];
        }),
      );
      const recorded = readings[ids[0]].filter((p) => p.value != null);
      const pairs = recorded.map((p, i) => ({ date: p.date, x: 40 + (i % 20), y: 50 + (i % 15) }));
      const nextDay = pairs.map((p) => ({ ...p, nextDate: shift(p.date, 1) }));
      const bins = [{ from: 7, to: 7.5, count: recorded.length }];
      // Weekly boxes over the recorded nights, Garmin's range from the second week, and both run groups.
      const box = { lowerWhisker: 50, q1: 53, median: 55, q3: 57, upperWhisker: 60 };
      const hrvInsights = (start: string, nights: { date: string }[]) => ({
        spreadBucket: "week",
        spread: Array.from({ length: Math.ceil(count / 7) }, (_, w) => ({
          from: shift(start, w * 7),
          to: shift(start, Math.min(count - 1, w * 7 + 6)),
          nights: 6,
          box,
        })),
        status: nights.map((p, i) => ({
          date: p.date,
          weeklyAvgMs: 55 + (i % 4),
          balancedLowMs: i < 7 ? null : 50,
          balancedHighMs: i < 7 ? null : 62,
          status: i < 7 ? null : "balanced",
        })),
        band: {
          eligible: Math.max(0, nights.length - 7),
          below: 0,
          within: Math.max(0, nights.length - 7),
          above: 0,
        },
        afterRun: [
          {
            context: "after-run",
            nights: 5,
            box: { ...box, median: -2 },
            points: nights.slice(0, 5).map((p, i) => ({ date: p.date, deltaMs: -4 + i })),
          },
          {
            context: "no-run",
            nights: 3,
            box: null,
            points: nights.slice(5, 8).map((p, i) => ({ date: p.date, deltaMs: 1 + i })),
          },
        ],
      });
      const windows = (start: string) =>
        recorded.map((_, i) => ({ date: shift(start, i), start: 23 + (i % 3) / 2, end: 31 }));
      return route.fulfill({
        json: {
          from,
          to,
          readings,
          ...(sleepPage
            ? {
                windows: windows(from),
                composition: {
                  count: recorded.length,
                  hours: [4, 1.5, 2, 0.5],
                  shares: [50, 18.75, 25, 6.25],
                },
                stressBeforeSleep: nextDay,
                distribution: bins,
              }
            : {
                hrvRestingHr: pairs,
                sleepBattery: pairs,
                stressNextDayBattery: nextDay,
                steps: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((name, i) => ({
                  name,
                  count: 10,
                  mean: 8000 + i * 100,
                })),
                calories: { count: recorded.length, kcal: [600, 1700, 200], shares: [24, 68, 8] },
                hrv: hrvInsights(from, recorded),
              }),
        },
      });
    }
    if (url.pathname === "/api/series") {
      requests.push(q);
      const from = q.get("from")!,
        to = q.get("to")!;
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
            // The readings stand in for the 7-day average the backend adds on request.
            rolling: q.get("rolling") ? points(from) : [],
          };
        });
      return route.fulfill({
        json: {
          from,
          to,
          bucket: q.get("bucket"),
          series,
        },
      });
    }
    return route.fulfill({ status: 404, json: {} });
  });
  return requests;
}

test("insights render across pages and mobile layouts", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.emulateMedia({ reducedMotion: "reduce" });
  const requests = await fixtures(page);
  const insightPaths: string[] = [];
  page.on("request", (r) => insightPaths.push(new URL(r.url()).pathname));
  for (const route of ["running", "sleep", "health"]) {
    const count = route === "running" ? 6 : route === "health" ? 8 : 5;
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
    if (route === "health") {
      const panels = page.locator(".insight-panel");
      await expect(panels.nth(5)).toContainText("HRV spread over time");
      await expect(panels.nth(5)).toContainText("grouped by week");
      await expect(panels.nth(6)).toContainText("Garmin 7-day HRV vs balanced range");
      await expect(panels.nth(7)).toContainText("HRV after a run");
      await expect(panels.nth(7)).toContainText("5 after a run · 3 without");
      // The unused histogram is gone, and the spread spans both columns above the two HRV panels.
      await expect(page.getByRole("heading", { name: /distribution/i })).toHaveCount(0);
      const bounds = await panels.evaluateAll((nodes) =>
        nodes.map((node) => node.getBoundingClientRect().toJSON() as DOMRect),
      );
      expect(bounds[5].width).toBeGreaterThan(bounds[6].width * 1.5);
      expect(bounds[6].top).toBe(bounds[7].top);
      const after = page.getByRole("figure", { name: "HRV after a run chart", exact: true });
      await expect(after).toHaveAccessibleDescription(/association, not a cause/);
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
    // The backend answers for the whole period, so the browser no longer pages through activities.
    if (route === "running") {
      expect(requests.some((q) => q.get("limit") === "100")).toBeFalsy();
      expect(
        requests.some((q) => q.has("from") && !q.has("metrics") && !q.has("limit")),
      ).toBeTruthy();
    }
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
  // Each insight page loads its readings and insights in one request.
  expect(insightPaths).toContain("/api/insights/sleep");
  expect(insightPaths).toContain("/api/insights/health");
  expect(errors).toEqual([]);
});

test("new insights show empty and retry states without fabricating data", async ({ page }) => {
  await fixtures(page);
  let fail = false;
  await page.route("**/api/insights/health?**", (route) => {
    const q = new URL(route.request().url()).searchParams;
    if (fail) return route.fulfill({ status: 503, json: {} });
    return route.fulfill({
      json: {
        from: q.get("from"),
        to: q.get("to"),
        readings: {},
        hrvRestingHr: [],
        sleepBattery: [],
        stressNextDayBattery: [],
        steps: [],
        calories: { count: 0, kcal: [0, 0, 0], shares: [0, 0, 0] },
        hrv: {
          spreadBucket: null,
          spread: [],
          status: [],
          band: { eligible: 0, below: 0, within: 0, above: 0 },
          afterRun: [],
        },
      },
    });
  });
  await page.goto("/health");
  await expect(page.locator(".insight-panel .chart-empty")).toHaveCount(8);
  await expect(page.getByText("No Garmin baseline in this period")).toBeVisible();
  await expect(page.locator(".insight-panel canvas")).toHaveCount(0);
  fail = true;
  await page.reload();
  await expect(page.locator(".insight-panel [role=alert]")).toHaveCount(8);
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
  // The selected range shows with its control, and the pages carry no range or boundary disclaimer.
  await expect(page.locator(".page-filters .range-span")).toContainText("–");
  await expect(page.getByText("Missing readings remain gaps")).toHaveCount(0);
  await page.goto("/running");
  await expect(page.locator(".page-filters .range-span")).toContainText("–");
  await expect(page.getByText("Boundary periods may be partial")).toHaveCount(0);
  await page.goto("/health");
  await expect(calendar.locator(".calendar-day").first()).toBeVisible();
  expect(await calendar.locator(".calendar-day").count()).toBeGreaterThanOrEqual(365);
  const day = calendar.getByRole("button", { name: /^\d+ \w+ 2026: 8,000 steps$/ }).first();
  await day.click();
  await expect(calendar.locator(".cell-readout")).toContainText("8,000 steps");
  await expect(calendar.getByRole("button", { name: /No steps recorded$/ }).first()).toBeAttached();
  expect(
    requests.some((q) => q.get("metrics") === "steps" && q.get("bucket") === "day"),
  ).toBeTruthy();
  // The calendar keeps its own year above the date filters, which sit above the charts they change.
  const calendarTop = (await calendar.boundingBox())!.y;
  const filtersTop = (await page.locator(".page-filters").boundingBox())!.y;
  const firstChart = (await page.locator(".chart-panel").first().boundingBox())!.y;
  expect(calendarTop).toBeLessThan(filtersTop);
  expect(filtersTop).toBeLessThan(firstChart);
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
  await expect(calendar.locator(".cell-readout")).toContainText("Score 78 (fair)");
  await expect(calendar.getByRole("button", { name: /No sleep score$/ }).first()).toBeAttached();
  await expect(calendar.locator(".calendar-key")).toHaveCount(0);
  expect(
    requests.some((q) => q.get("metrics") === "sleepScore" && q.get("bucket") === "day"),
  ).toBeTruthy();
});

test("pages have no header bar or visible title, and grouping sits by the range", async ({
  page,
}) => {
  await fixtures(page);
  await page.setViewportSize({ width: 1000, height: 800 });
  await page.goto("/health");
  // The sidebar marks the page, so its title is only announced.
  const title = page.getByRole("heading", { name: "Health", exact: true, level: 1 });
  await expect(title).toHaveClass(/visually-hidden/);
  await expect(
    page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Health" }),
  ).toHaveAttribute("aria-current", "page");
  await expect(page.locator("header")).toHaveCount(0);
  // Manual sync lives on System; only the stale-data banner offers one elsewhere.
  await expect(page.locator("main").getByRole("button", { name: "Sync now" })).toHaveCount(0);
  // The calendar opens the page, and the range and its grouping share one row.
  const main = (await page.locator("main").boundingBox())!;
  const calendar = (await page.locator(".running-calendar").boundingBox())!;
  expect(calendar.y - main.y).toBeLessThan(40);
  const range = (await page.getByLabel("Date range").boundingBox())!;
  const group = (await page.getByRole("radiogroup", { name: "Group by" }).boundingBox())!;
  expect(Math.abs(range.y + range.height / 2 - (group.y + group.height / 2))).toBeLessThan(20);
});

test("running separates volume and trends and uses only the selected period", async ({ page }) => {
  const requests = await fixtures(page);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/running");
  await expect(page.getByLabel("Date range")).toHaveValue("quarter");
  await expect(
    page.getByRole("radiogroup", { name: "Group by" }).getByRole("radio", { name: "Week" }),
  ).toBeChecked();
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
  await page
    .getByRole("radiogroup", { name: "Group by" })
    .getByRole("radio", { name: "Month" })
    .check();
  await expect(volume.getByText("Monthly total distance", { exact: true })).toBeVisible();
  await expect(trends.getByText("Monthly time-weighted heart rate", { exact: true })).toBeVisible();
  await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
  for (const id of ["distance", "runs", "duration", "elevation", "pace", "runHr"])
    expect(
      requests.some((q) => q.get("metrics") === id && q.get("bucket") === "month"),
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
  expect(requests.filter((q) => q.has("metrics")).every((q) => !q.has("comparison"))).toBeTruthy();
});

test("sleep and health split scales and keep nightly composition daily", async ({ page }) => {
  const requests = await fixtures(page);
  await page.goto("/sleep");
  await expect(page.getByLabel("Date range")).toHaveValue("quarter");
  await expect(
    page.getByRole("radiogroup", { name: "Group by" }).getByRole("radio", { name: "Day" }),
  ).toBeChecked();
  await expect(page.getByRole("region", { name: "Sleep over time" }).locator("canvas")).toHaveCount(
    2,
  );
  await expect(page.getByRole("heading", { name: "Bedtime & wake time", exact: true })).toHaveCount(
    0,
  );
  await page
    .getByRole("radiogroup", { name: "Group by" })
    .getByRole("radio", { name: "Month" })
    .check();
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
  await page
    .getByRole("radiogroup", { name: "Group by" })
    .getByRole("radio", { name: "Week" })
    .check();
  await expect(page.getByText("Weekly total steps", { exact: true })).toBeVisible();
  await expect(page.getByText("Weekly mean of daily peaks", { exact: true })).toBeVisible();
  await expect(page.getByLabel("Comparison", { exact: true })).toHaveCount(0);
});
