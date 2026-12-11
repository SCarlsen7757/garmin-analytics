import { test, expect, type Page } from "@playwright/test";
import { shift } from "../src/lib/dates";

async function sampleAnalytics(page: Page) {
  await page.route("**/api/sync", (route) =>
    route.fulfill({
      json: {
        configured: true,
        lastSuccess: "2026-10-27T07:00:00Z",
        phase: "Up to date",
        error: null,
        busy: false,
        historyComplete: true,
        capabilities: [],
        backfill: [],
      },
    }),
  );
  await page.route("**/api/overview", (route) =>
    route.fulfill({
      json: {
        today: "2026-10-27",
        earliestDate: "2025-01-01",
        latest: {
          sleep: { date: "2026-10-27", value: 7.4 },
          restingHr: { date: "2026-10-27", value: 49 },
          hrv: { date: "2026-10-27", value: 62 },
        },
        last7DaysDistanceKm: 18.2,
        last7DaysRuns: 3,
        last7DaysDurationSeconds: 6500,
      },
    }),
  );
  await page.route("**/api/series?**", (route) => {
    const query = new URL(route.request().url()).searchParams;
    const ids = query.get("metrics")!.split(",");
    // One request carries every metric of a chart, up to the API's limit of 12.
    expect(ids.length).toBeLessThanOrEqual(12);
    const definitions: Record<string, [string, string, (number | null)[]]> = {
      distance: ["Distance", "km", [14, 26, null, 18, 32]],
      runs: ["Runs", "", [2, 4, null, 3, 5]],
      duration: ["Duration", "h", [1.2, 2.5, null, 1.6, 3]],
      elevation: ["Elevation", "m", [40, 120, null, 70, 160]],
      sleep: ["Sleep duration", "h", [7.5, 8, null, 6.8, 7.4]],
      light: ["Light sleep", "h", [4, 4.5, null, 3.5, 4]],
      deep: ["Deep sleep", "h", [1.5, 1.5, null, 1.3, 1.4]],
      rem: ["REM sleep", "h", [2, 2, null, 2, 2]],
      awake: ["Awake during sleep", "h", [0.3, 0.5, null, 0.2, 0.4]],
      restingHr: ["Resting heart rate", "bpm", [51, 49, null, 52, 49]],
    };
    return route.fulfill({
      json: {
        from: query.get("from"),
        to: query.get("to"),
        bucket: query.get("bucket"),
        comparisonFrom: null,
        comparisonTo: null,
        series: ids.map((id) => {
          const [label, unit, values] = definitions[id] ?? definitions.sleep;
          return {
            metric: { id, label, unit },
            points: values.map((value, i) => ({
              date: `2026-10-${String(i * 6 + 1).padStart(2, "0")}`,
              value,
              count: value == null ? 0 : 1,
            })),
            comparison: [],
          };
        }),
      },
    });
  });
}

test("Overview streak and narrow grouped bars stay compact and readable", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await sampleAnalytics(page);
  await page.route("**/api/series?**", async (route) => {
    const query = new URL(route.request().url()).searchParams;
    const ids = query.get("metrics")!;
    if (ids !== "runs" && ids !== "distance" && ids !== "distance,runs" && ids !== "duration")
      return route.fallback();
    const weekly = Array.from({ length: 14 }, (_, i) => ({
      date: shift("2026-07-27", i * 7),
      value: (i % 4) + 1,
      observations: 1,
    }));
    return route.fulfill({
      json: {
        from: query.get("from"),
        to: query.get("to"),
        bucket: "week",
        comparisonFrom: null,
        comparisonTo: null,
        series: ids.split(",").map((id) => ({
          metric: {
            id,
            label:
              id === "distance"
                ? "Running distance"
                : id === "runs"
                  ? "Run frequency"
                  : "Time on feet",
            unit: id === "distance" ? "km" : id === "runs" ? "runs" : "h",
          },
          points: weekly.map((p) => ({ ...p, value: id === "distance" ? p.value * 5 : p.value })),
          comparison: [],
        })),
      },
    });
  });
  // Fourteen consecutive weeks with runs, ending in the current week of 26 October.
  await page.route("**/api/insights/streak?**", (route) => {
    const weeks = Number(new URL(route.request().url()).searchParams.get("weeks"));
    return route.fulfill({
      json: {
        currentWeek: "2026-10-26",
        streak: 14,
        weeks: Array.from({ length: weeks }, (_, i) => {
          const date = shift("2026-10-26", -7 * (weeks - 1 - i));
          const index = (Date.parse(date) - Date.parse("2026-07-27")) / (7 * 86400000);
          return { date, runs: index >= 0 ? (index % 4) + 1 : null };
        }),
      },
    });
  });
  await page.goto("/");
  const streak = page.locator(".weekly-streak");
  await expect(streak.locator(".streak-count")).toHaveText("14 weeks");
  await expect(streak.getByRole("heading", { name: "Current running streak" })).toBeVisible();
  // The count is the headline, so it is larger than the caption heading above it in the DOM.
  const [countSize, titleSize] = await Promise.all(
    [".streak-count", ".streak-title"].map((selector) =>
      streak.locator(selector).evaluate((e) => parseFloat(getComputedStyle(e).fontSize)),
    ),
  );
  expect(countSize).toBeGreaterThan(titleSize * 2);
  // Wide panels show half a year in large squares, without a legend.
  await expect(streak.locator(".calendar-day")).toHaveCount(26);
  expect(
    await streak
      .locator(".calendar-day")
      .first()
      .evaluate((e) => e.getBoundingClientRect().width),
  ).toBeGreaterThanOrEqual(24);
  await expect(streak.locator(".calendar-legend")).toHaveCount(0);
  await streak.getByRole("button", { name: "Week of 26 Oct 2026: 2 runs", exact: true }).click();
  await expect(streak.getByRole("status")).toHaveText("Week of 26 Oct 2026: 2 runs");
  await streak.screenshot({ path: "test-results/weekly-streak-desktop.png" });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole("button", { name: "Collapse sidebar", exact: true })).toHaveAttribute(
    "aria-expanded",
    "false",
  );
  await expect(streak.locator(".streak-current")).toBeInViewport();
  // Narrow screens show fewer weeks rather than a scrollbar.
  await expect
    .poll(() => streak.locator(".streak-strip").evaluate((e) => e.scrollWidth - e.clientWidth))
    .toBeLessThanOrEqual(0);
  expect(await streak.locator(".calendar-day").count()).toBeLessThan(26);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  ).toBeTruthy();
  await streak.screenshot({ path: "test-results/weekly-streak-mobile.png" });
  await page.setViewportSize({ width: 1026, height: 1000 });
  await page.goto("/running");
  await page.getByLabel("Date range").selectOption("quarter");
  const bars = page
    .locator(".chart-panel")
    .filter({ has: page.getByRole("heading", { name: "Distance", exact: true }) });
  const widths = async () =>
    bars.locator("canvas").evaluate((canvas: HTMLCanvasElement) => {
      const ratio = canvas.width / canvas.getBoundingClientRect().width;
      const pixels = canvas
        .getContext("2d")!
        .getImageData(0, Math.round(canvas.height - 63 * ratio), canvas.width, 1).data;
      const runs: number[] = [];
      let width = 0;
      for (let x = 0; x < canvas.width; x++) {
        const green =
          pixels[x * 4] === 129 && pixels[x * 4 + 1] === 184 && pixels[x * 4 + 2] === 170;
        if (green) width++;
        else if (width) {
          runs.push(width / ratio);
          width = 0;
        }
      }
      return runs;
    });
  await expect(bars.locator("canvas")).toBeVisible();
  await expect.poll(async () => (await widths()).length).toBe(14);
  expect(Math.min(...(await widths()))).toBeGreaterThanOrEqual(3);
  await bars.screenshot({ path: "test-results/responsive-bars-tablet.png" });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(async () => Math.min(...(await widths()))).toBeGreaterThanOrEqual(3);
  await bars.screenshot({ path: "test-results/responsive-bars-mobile.png" });
});

test("running calendar and nightly sleep stacks support daily data and mobile layouts", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const queries: URLSearchParams[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/api/series?")) queries.push(new URL(request.url()).searchParams);
  });
  await sampleAnalytics(page);
  await page.goto("/running");
  const calendar = page.locator(".running-calendar");
  await expect(calendar.getByRole("heading", { name: "Running calendar" })).toBeVisible();
  await calendar.getByRole("button", { name: "1 Oct 2026: 14 km", exact: true }).click();
  await expect(calendar.getByRole("status")).toHaveText("1 Oct 2026: 14 km");
  await calendar.getByRole("button", { name: "2 Oct 2026: No recorded run", exact: true }).click();
  await expect(calendar.getByRole("status")).toHaveText("2 Oct 2026: No recorded run");
  expect(
    queries.some(
      (q) =>
        q.get("metrics") === "distance" &&
        q.get("bucket") === "day" &&
        q.get("comparison") === "none",
    ),
  ).toBeTruthy();
  await calendar.screenshot({ path: "test-results/running-calendar-desktop.png" });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole("button", { name: "Collapse sidebar", exact: true })).toHaveAttribute(
    "aria-expanded",
    "false",
  );
  await calendar.screenshot({ path: "test-results/running-calendar-mobile.png" });
  await expect(calendar.locator(".calendar-key, .chart-footnote")).toHaveCount(0);
  await expect(calendar.locator(".calendar-day").first()).toHaveText("");
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  ).toBeTruthy();
  // The calendar always covers at least the last year, whatever the range.
  await page.getByLabel("Date range").selectOption("week");
  expect(await calendar.locator(".calendar-day").count()).toBeGreaterThanOrEqual(365);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  ).toBeTruthy();
  await expect(
    calendar.getByRole("button", { name: "28 Oct 2025: No recorded run", exact: true }),
  ).toBeAttached();
  await calendar.getByLabel("Calendar year").selectOption("2025");
  await expect(calendar.locator(".calendar-day")).toHaveCount(365);
  await expect(
    calendar.getByRole("button", { name: "1 Jan 2025: No recorded run", exact: true }),
  ).toBeAttached();
  await calendar.getByLabel("Calendar year").selectOption("2026");
  // The current year stops at today, and later days are empty squares.
  await expect(calendar.locator(".calendar-day")).toHaveCount(300);
  await page.goto("/sleep");
  const stages = page
    .locator(".chart-panel")
    .filter({ has: page.getByRole("heading", { name: "Sleep stages", exact: true }) });
  await expect(stages.locator("canvas")).toBeVisible();
  const stagesFigure = stages.getByRole("figure", { name: "Sleep stages chart" });
  const disclosure = stagesFigure.getByText("Show data as table", { exact: true });
  await disclosure.click();
  const light = stagesFigure.getByRole("table", { name: /Light sleep/ });
  await expect(light.getByRole("columnheader", { name: "Light sleep (h)" })).toBeVisible();
  await expect(light.getByRole("row", { name: "2026-10-13 No reading" })).toBeVisible();
  await disclosure.click();
  // All three stages come from one daily request.
  expect(
    queries.some((q) => q.get("metrics") === "light,deep,rem" && q.get("bucket") === "day"),
  ).toBeTruthy();
  await stages.screenshot({ path: "test-results/sleep-stages-mobile.png" });
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  ).toBeTruthy();
  await page.setViewportSize({ width: 1440, height: 1000 });
  await stages.screenshot({ path: "test-results/sleep-stages-desktop.png" });
  expect(errors).toEqual([]);
});

test("dark overview shows data-driven contours and grey gap keys on desktop and mobile", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await sampleAnalytics(page);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Running summary" })).toBeVisible();
  await expect(page.locator("canvas")).toHaveCount(3);
  await expect(page.getByText("90 km", { exact: false }).first()).toBeVisible();
  // Distance leads in the largest type, with the other totals in one row below it and each
  // label under its number.
  const stats = page.locator(".period-stats > div");
  await expect(stats.locator("dt")).toHaveText([
    /^Distance · Last 4 weeks$/,
    "Runs completed",
    "Time on feet",
    "Elevation gain",
  ]);
  const boxes = await stats.evaluateAll((items) =>
    items.map((item) => {
      const value = item.querySelector("dd")!.getBoundingClientRect();
      const label = item.querySelector("dt")!.getBoundingClientRect();
      return {
        top: value.top,
        labelBelow: label.top >= value.bottom - 1,
        size: parseFloat(getComputedStyle(item.querySelector("dd")!).fontSize),
        weight: Number(getComputedStyle(item.querySelector("dd")!).fontWeight),
      };
    }),
  );
  expect(boxes.every((box) => box.labelBelow && box.weight >= 700)).toBeTruthy();
  expect(boxes[0].size).toBeGreaterThan(boxes[1].size * 1.5);
  expect(new Set(boxes.slice(1).map((box) => Math.round(box.top))).size).toBe(1);
  expect(boxes[1].top).toBeGreaterThan(boxes[0].top);
  await expect(page.getByText("Totals of imported records", { exact: false })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Latest measurements", exact: true })).toHaveCount(
    0,
  );
  await expect(page.getByText("Running last 7 days", { exact: true })).toBeVisible();
  const contourPaths = await page
    .locator(".terrain-figure path")
    .evaluateAll((paths) => paths.map((p) => p.getAttribute("d") ?? ""));
  expect(contourPaths.every((d) => d.includes("C") && !d.includes("L"))).toBeTruthy();
  // The contours are decorative, so the figure is hidden from the accessibility tree.
  await expect(page.locator('.terrain-figure[aria-hidden="true"] svg path')).toHaveCount(16);
  await expect(page.getByRole("img", { name: /terrain contours/ })).toHaveCount(0);
  await expect(page.locator(".terrain-figure line")).toHaveCount(0);
  const bounds = await page.locator(".terrain-summary").boundingBox();
  const terrainBounds = await page.locator(".terrain-figure").boundingBox();
  expect(Math.abs(bounds!.width - terrainBounds!.width)).toBeLessThan(3);
  expect(Math.abs(bounds!.height - terrainBounds!.height)).toBeLessThan(3);
  const coverage = await page.locator(".terrain-figure svg > g").evaluate((element) => {
    const box = (element as SVGGraphicsElement).getBBox();
    return { x: box.x, y: box.y, width: box.width, height: box.height };
  });
  expect(coverage.width).toBeGreaterThan(590);
  expect(coverage.height).toBeGreaterThan(210);
  await expect(page.locator(".terrain-figure clipPath")).toHaveCount(0);
  await expect(page.locator(".terrain-figure circle")).toHaveCount(0);
  await expect(page.locator(".terrain-figure [tabindex]")).toHaveCount(0);
  await expect(page.locator(".terrain-figure figcaption")).toHaveCount(0);
  await expect(
    page.getByText("Missing readings · dotted connectors are not measurements"),
  ).toHaveCount(0);
  await expect(page.locator("body")).toHaveCSS("background-color", "rgb(20, 29, 36)");
  await expect(page.getByText("Progress is a pattern.")).toHaveCount(0);
  await page.screenshot({ path: "test-results/design-overview-desktop.png", fullPage: true });
  // The period sits in the summary tile and sets the charts below it too.
  const period = page.locator(".terrain-summary").getByLabel("Overview period");
  await period.selectOption("quarter");
  await expect(page.locator(".period-stats dt").first()).toHaveText("Distance · Last 3 months");
  await expect(page.getByText("Weekly total distance · Last 3 months")).toBeVisible();
  await expect(page.locator(".terrain-data > p")).toHaveCount(0);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await expect(page.getByRole("heading", { name: "Running summary" })).toBeVisible();
  await expect(page.locator("canvas")).toHaveCount(3);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  ).toBeTruthy();
  await page.screenshot({ path: "test-results/design-overview-mobile.png", fullPage: true });
  expect(errors).toEqual([]);
});

test("System is operational only, polls, and does not request personal analytics or trigger sync", async ({
  page,
  request,
}) => {
  const response = await request.get("/api/system");
  expect(response.status()).toBe(200);
  const fixture = await response.json();
  expect(fixture.database).toBe("connected");
  expect(["online", "disabled", "unconfigured"]).toContain(fixture.worker);
  expect(fixture).not.toHaveProperty("latest");
  const personalRequests: string[] = [];
  let syncPosts = 0;
  let systemPolls = 0;
  page.on("request", (req) => {
    if (/\/api\/(overview|series|activities|metrics)/.test(req.url()))
      personalRequests.push(req.url());
    if (req.url().includes("/api/sync") && req.method() === "POST") syncPosts++;
  });
  await page.route("**/api/system", (route) => {
    systemPolls++;
    return route.fulfill({ json: fixture });
  });
  await page.goto("/system");
  await expect(page.getByRole("heading", { name: "System", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Import", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Garmin", exact: true })).toBeVisible();
  await expect.poll(() => systemPolls, { timeout: 12000 }).toBeGreaterThan(1);
  expect(personalRequests).toEqual([]);
  expect(syncPosts).toBe(0);
  await page.screenshot({ path: "test-results/design-system-desktop.png", fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await expect(page.getByRole("heading", { name: "Import", exact: true })).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  ).toBeTruthy();
  await page.route("**/api/system", (route) =>
    route.fulfill({ status: 503, json: { detail: "Unavailable" } }),
  );
  await page.reload();
  await expect(
    page.getByRole("alert").filter({ hasText: "Backend status is unavailable" }),
  ).toBeVisible();
});

test("gradient elevation and segmented grouped columns render with screenshots", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await sampleAnalytics(page);
  await page.route("**/api/activities/424242", (route) =>
    route.fulfill({
      json: {
        activity: {
          id: 424242,
          name: "Elevation rendering fixture",
          date: "2026-10-25",
          startedAt: "2026-10-25T08:00:00Z",
          distanceKm: 12,
          durationSeconds: 4200,
          averageHr: 145,
          detailStatus: "available",
        },
        laps: [],
        samples: Array.from({ length: 160 }, (_, i) => ({
          timestamp: new Date(Date.UTC(2026, 9, 25, 8, 0, i * 25)).toISOString(),
          distanceKm: (i * 12) / 159,
          elevationM: 55 + 24 * Math.sin((i / 159) * Math.PI) ** 2 + 3 * Math.sin(i * 1.8),
          heartRate: 135 + 15 * Math.sin(i / 20),
          pace: 5.5 + 0.6 * Math.sin(i / 12),
        })),
      },
    }),
  );
  await page.goto("/running/424242");
  const elevation = page
    .locator("section")
    .filter({ has: page.getByRole("heading", { name: "Elevation profile", exact: true }) });
  await expect(elevation.locator("canvas")).toBeVisible();
  await elevation.screenshot({
    path: "test-results/gradient-elevation-desktop.png",
    animations: "disabled",
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole("button", { name: "Collapse sidebar", exact: true })).toHaveAttribute(
    "aria-expanded",
    "false",
  );
  await elevation.screenshot({
    path: "test-results/gradient-elevation-mobile.png",
    animations: "disabled",
  });
  await expect(elevation).toHaveCSS("content-visibility", "auto");
  await expect
    .poll(() =>
      elevation.locator("canvas").evaluate((canvas: HTMLCanvasElement) => {
        const plotWidth = canvas.closest(".chart-canvas")!.getBoundingClientRect().width;
        return Math.abs(canvas.width / devicePixelRatio - plotWidth);
      }),
    )
    .toBeLessThan(2);
  await page.route("**/api/activities?**", (route) =>
    route.fulfill({ json: { items: [], total: 0, offset: 0, limit: 15 } }),
  );
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/running");
  const columns = page
    .locator(".chart-panel")
    .filter({ has: page.getByRole("heading", { name: "Distance", exact: true }) });
  await expect(columns.locator("canvas")).toBeVisible();
  await columns.screenshot({
    path: "test-results/segmented-columns-desktop.png",
    animations: "disabled",
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await columns.screenshot({
    path: "test-results/segmented-columns-mobile.png",
    animations: "disabled",
  });
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  ).toBeTruthy();
  expect(errors).toEqual([]);
});

test("status banners stand out by severity on desktop and mobile", async ({ page }) => {
  const base = {
    configured: true,
    lastSuccess: new Date().toISOString(),
    phase: "Idle",
    error: null,
    busy: false,
    historyComplete: true,
    historyStart: "2015-01-01",
    progress: null,
    backfill: [],
    capabilities: [],
  };
  const severities = {
    info: { ...base, historyComplete: false, progress: 0.426 },
    warning: { ...base, lastSuccess: new Date(Date.now() - 30 * 3600_000).toISOString() },
    error: { ...base, error: "Garmin rejected the API key." },
  };
  let sync: object = base;
  await page.route("**/api/sync", (route) =>
    route.request().method() !== "GET"
      ? route.fulfill({ status: 202, json: {} })
      : route.fulfill({ json: sync }),
  );
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 844 });
    for (const [severity, status] of Object.entries(severities)) {
      sync = status;
      await page.goto("/");
      const banner = page.locator(`.status-banner[data-severity="${severity}"]`);
      await expect(banner).toBeVisible();
      // A solid band across the top of the workspace, outside the page's width limit.
      await expect(banner).not.toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
      await expect(page.locator("main .status-banner")).toHaveCount(0);
      const [band, workspace] = await Promise.all([
        banner.boundingBox(),
        page.locator(".workspace").boundingBox(),
      ]);
      expect(Math.abs(band!.width - workspace!.width)).toBeLessThan(2);
      await expect(banner.locator(".status-banner-kicker")).toHaveText(
        ({ info: "Live", warning: "Attention", error: "Alert" } as Record<string, string>)[
          severity
        ],
      );
      await banner.screenshot({ path: `test-results/status-banner-${severity}-${width}.png` });
    }
  }
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  ).toBeTruthy();
});
