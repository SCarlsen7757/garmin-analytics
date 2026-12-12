import { test, expect } from "@playwright/test";

test("live overview and navigation render without browser errors", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("response", (r) => {
    if (r.url().includes("/api/series?") && !r.ok()) errors.push(`Series HTTP ${r.status()}`);
  });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Overview", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Latest measurements" })).toHaveCount(0);
  await expect(page.getByText("Loading readings…")).toHaveCount(0, { timeout: 30000 });
  await expect(page.getByText("Loading running summary…")).toHaveCount(0, { timeout: 30000 });
  await expect(page.getByText("Could not load running summary.")).toHaveCount(0);
  for (const name of ["Running", "Sleep", "Health", "Explorer"]) {
    await page.getByRole("navigation").getByRole("link", { name, exact: true }).click();
    await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
  }
  expect(errors).toEqual([]);
});
test("filters live in the URL and only the sync status polls", async ({ page }) => {
  // A settled status, so an import running on the test stack does not refresh the charts.
  const lastSuccess = new Date().toISOString();
  await page.route("**/api/sync", (route) =>
    route.request().method() !== "GET"
      ? route.fallback()
      : route.fulfill({
          json: {
            configured: true,
            lastSuccess,
            phase: "Up to date",
            error: null,
            busy: false,
            historyComplete: true,
            historyStart: "2000-01-01",
            progress: 1,
            backfill: [],
            capabilities: [],
          },
        }),
  );
  await page.clock.install();
  await page.goto("/sleep");
  await page.getByLabel("Date range").selectOption("year");
  await page
    .getByRole("radiogroup", { name: "Group by" })
    .getByRole("radio", { name: "Week" })
    .check();
  await expect(page).toHaveURL(/\/sleep\?range=year&bucket=week$/);
  await page.reload();
  await expect(page.getByLabel("Date range")).toHaveValue("year");
  await expect(
    page.getByRole("radiogroup", { name: "Group by" }).getByRole("radio", { name: "Week" }),
  ).toBeChecked();
  // Sleep, Health and Explorer share filters; Running keeps its own.
  const main = page.getByRole("navigation", { name: "Main" });
  await expect(main.getByRole("link", { name: "Health" })).toHaveAttribute(
    "href",
    "/health?range=year&bucket=week",
  );
  await expect(main.getByRole("link", { name: "Running" })).toHaveAttribute("href", "/running");
  await main.getByRole("link", { name: "Health" }).click();
  await expect(page).toHaveURL(/\/health\?range=year&bucket=week$/);
  await expect(page.getByLabel("Date range")).toHaveValue("year");
  await page.goBack();
  await expect(page).toHaveURL(/\/sleep\?range=year&bucket=week$/);
  await expect(
    page.getByRole("radiogroup", { name: "Group by" }).getByRole("radio", { name: "Week" }),
  ).toBeChecked();
  await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
  // Two minutes later, the only requests are sync status polls.
  const requests: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.pathname.startsWith("/api/")) requests.push(`${request.method()} ${url.pathname}`);
  });
  for (let tick = 0; tick < 12; tick++) {
    await page.clock.runFor("00:10");
    await page.waitForTimeout(100);
  }
  expect(requests.length).toBeGreaterThanOrEqual(10);
  expect(new Set(requests)).toEqual(new Set(["GET /api/sync"]));
});

test("an import in progress refreshes charts about once a minute", async ({ page }) => {
  await page.clock.install();
  let step = 0;
  await page.route("**/api/sync", (route) =>
    route.request().method() !== "GET"
      ? route.fallback()
      : route.fulfill({
          json: {
            configured: true,
            lastSuccess: "2026-12-09T06:00:00Z",
            phase: `Sleep · step ${step++}`,
            error: null,
            busy: false,
            historyComplete: false,
            historyStart: "2000-01-01",
            progress: 0.5,
            backfill: [],
            capabilities: [],
          },
        }),
  );
  await page.goto("/sleep");
  await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
  let series = 0;
  page.on("request", (request) => {
    if (new URL(request.url()).pathname === "/api/series") series++;
  });
  // Each tick is one status poll that reports progress; charts refresh at most once a minute.
  const refreshed: number[] = [];
  for (let tick = 1; tick <= 18; tick++) {
    const before = series;
    await page.clock.runFor("00:10");
    await page.waitForTimeout(150);
    if (series > before) refreshed.push(tick);
  }
  expect(refreshed.length).toBeGreaterThanOrEqual(2);
  for (let i = 1; i < refreshed.length; i++)
    expect(refreshed[i] - refreshed[i - 1]).toBeGreaterThanOrEqual(6);
});

test("import progress shows in the banner between syncs and per source on System", async ({
  page,
  request,
}) => {
  await page.route("**/api/sync", (route) =>
    route.request().method() !== "GET"
      ? route.fallback()
      : route.fulfill({
          json: {
            configured: true,
            lastSuccess: new Date().toISOString(),
            phase: "Sleep · Checkpoint: 2020-06-30",
            error: null,
            busy: false,
            historyComplete: false,
            historyStart: "2015-01-01",
            progress: 0.426,
            backfill: [],
            capabilities: [
              { name: "hrv", status: "available", checkedAt: "2026-12-10T10:00:00Z" },
              { name: "sleep", status: "available-no-data", checkedAt: "2026-12-10T10:00:00Z" },
              { name: "weight", status: "unavailable", checkedAt: "2026-12-10T10:00:00Z" },
            ],
          },
        }),
  );
  await page.goto("/");
  // The announcer speaks the condition once; the banner shows it with the progress.
  const announced = page.getByRole("status").filter({ hasText: "Importing your Garmin history" });
  await expect(announced).toContainText("Importing history back to 1 Jan 2015.");
  const banner = page.locator('.status-banner[data-severity="info"]');
  await expect(banner).toContainText("Importing history back to 1 Jan 2015.");
  await expect(banner).toContainText("Unavailable from Garmin: weight.");
  await expect(banner).toContainText("42%");
  await expect(banner.getByRole("link", { name: "See data availability" })).toHaveAttribute(
    "href",
    "/system#data-availability",
  );
  await expect(page.getByRole("progressbar", { name: "Garmin history imported" })).toHaveAttribute(
    "value",
    "0.426",
  );

  const fixture = await (await request.get("/api/system")).json();
  await page.route("**/api/system", (route) =>
    route.fulfill({
      json: {
        ...fixture,
        historyStart: "2015-01-01",
        importProgress: 0.75,
        phase: "Sleep · Checkpoint: 2020-06-30",
        nextRetry: "2026-12-10T12:05:00Z",
        runtime: { ...fixture.runtime, garmin: { requests: 412, failures: 2, rateLimits: 1 } },
        checkpoints: [
          { name: "Sleep", status: "in-progress", progress: 0.5, note: null },
          { name: "HRV", status: "complete", progress: 1, note: null },
          { name: "Weight", status: "retrying", progress: 0.4, note: null },
          {
            name: "Activity files",
            status: "in-progress",
            progress: 0.9,
            note: "3 without a readable file",
          },
        ],
      },
    }),
  );
  await page.goto("/system");
  await expect(page.getByText("From 1 Jan 2015")).toBeVisible();
  await expect(
    page.getByRole("progressbar", { name: "All Garmin history imported" }),
  ).toHaveAttribute("value", "0.75");
  await expect(page.getByRole("progressbar", { name: "Sleep imported" })).toHaveAttribute(
    "value",
    "0.5",
  );
  // A complete source shows a word, not a full bar; checkpoint details are not shown.
  const table = page.getByRole("table", { name: "Import progress by source" });
  await expect(table.getByRole("row", { name: /HRV/ })).toHaveText(/HRV\s*Complete/);
  await expect(page.getByRole("progressbar", { name: "HRV imported" })).toHaveCount(0);
  await expect(table.getByRole("row", { name: /Weight/ })).toContainText("Retrying");
  await expect(table.getByRole("row", { name: /Activity files/ })).toContainText(
    "3 without a readable file",
  );
  await expect(page.getByRole("list", { name: "Service health" })).toContainText("Next retry");
  await expect(
    page.getByText("412 requests · 2 failed · 1 rate limited since startup"),
  ).toBeVisible();
  const availability = page.getByRole("table", { name: "Garmin data availability by source" });
  await expect(availability.getByRole("row")).toHaveText([
    /Sleep\s*No records returned/,
    /HRV\s*Available/,
    /Weight\s*Unavailable from Garmin/,
  ]);
});

test("explorer supports separate trends, relationships and distributions", async ({ page }) => {
  await page.goto("/explorer");
  await expect(page.getByLabel("First metric").locator("option")).not.toHaveCount(0);
  await page.getByLabel("Date range").selectOption("all");
  await page
    .getByRole("radiogroup", { name: "Group by" })
    .getByRole("radio", { name: "Month" })
    .check();
  await expect(page.getByLabel("Comparison", { exact: true })).toHaveCount(0);
  await page.getByLabel("First metric").selectOption("distance");
  await page.getByLabel("Second metric").selectOption("duration");
  await page.getByLabel("Display").selectOption("bar");
  await expect(page.locator(".chart-panel canvas")).toHaveCount(2);
  await page.getByLabel("Date range").selectOption("custom");
  await expect(page.getByLabel("Start date")).toBeVisible();
  await page.getByLabel("Start date").fill("2026-09-01");
  await page.getByLabel("End date").fill("2026-09-30");
  await expect(page.getByText("1 Sept 2026 – 30 Sept 2026")).toBeVisible();
  await page.getByLabel("View", { exact: true }).selectOption("relationship");
  await expect(page.locator(".insight-panel canvas")).toHaveCount(1);
  await expect(page.getByText(/paired days/)).toBeVisible();
  await page.getByLabel("View", { exact: true }).selectOption("distribution");
  await expect(page.getByLabel("Second metric")).toHaveCount(0);
  await expect(page.locator(".insight-panel canvas")).toHaveCount(1);
  await expect(page.locator(".insight-panel .panel-heading > span")).toHaveText(/^\d+ days$/);
  await page.getByLabel("View", { exact: true }).selectOption("relationship");
  await page.getByLabel("Second metric").selectOption("");
  await expect(
    page.getByText("Select a second measurement to explore a relationship."),
  ).toBeVisible();
});
test("run details expose laps and sample charts", async ({ page, request }) => {
  const response = await request.get("/api/activities?limit=1");
  const data = await response.json();
  test.skip(!data.items?.length, "No imported running activity yet");
  await page.goto(`/running/${data.items[0].id}`);
  await expect(page.getByRole("heading", { name: data.items[0].name, exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Laps", exact: true, level: 2 })).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Heart rate through your run", level: 2 }),
  ).toBeVisible();
  const laps = page.getByRole("region", { name: "Run laps" });
  await expect(laps).toHaveAttribute("tabindex", "0");
  await expect(laps.getByRole("columnheader", { name: "Lap", exact: true })).toBeVisible();
  await expect(page.getByText(/^Diff compares each lap/)).toBeVisible();
});
test("empty history and offline chart have honest states", async ({ page }) => {
  await page.route("**/api/series?**", (route) =>
    route.fulfill({
      json: {
        from: "2026-01-01",
        to: "2026-01-02",
        bucket: "day",
        series: [],
      },
    }),
  );
  await page.goto("/sleep");
  await expect(page.getByText("No readings in this period").first()).toBeVisible();
  await page.unroute("**/api/series?**");
  await page.route("**/api/series?**", (route) =>
    route.fulfill({ status: 503, json: { detail: "Unavailable" } }),
  );
  await page.reload();
  await expect(page.getByText("Could not load this chart.").first()).toBeVisible();
});
test("custom and preset ranges recover from unavailable date metadata", async ({ page }) => {
  let configAvailable = false;
  await page.route("**/api/config", (route) =>
    configAvailable
      ? route.fulfill({ json: { timeZone: "UTC" } })
      : route.fulfill({ status: 503, json: {} }),
  );
  await page.route("**/api/overview", (route) => route.fulfill({ status: 503, json: {} }));
  await page.route("**/api/sync", (route) => route.fulfill({ json: { configured: false } }));
  await page.route("**/api/activities?**", (route) =>
    route.fulfill({ json: { items: [], total: 0 } }),
  );
  await page.route("**/api/series?**", (route) => route.fulfill({ json: { series: [] } }));
  const noRuns = { runs: [], heartRate: [], distance: [], climbing: [] };
  await page.route("**/api/insights/running?**", (route) =>
    configAvailable
      ? route.fulfill({
          json: {
            timeZone: "UTC",
            period: noRuns,
            rhythm: [
              "Monday",
              "Tuesday",
              "Wednesday",
              "Thursday",
              "Friday",
              "Saturday",
              "Sunday",
            ].map((name) => ({ name, seconds: 0, runs: 0, share: 0 })),
            startWindows: ["00–04", "04–08", "08–12", "12–16", "16–20", "20–24"].map((name) => ({
              name,
              count: 0,
              share: 0,
            })),
          },
        })
      : route.fulfill({ status: 503, json: {} }),
  );

  const custom = page.waitForRequest((request) => {
    const url = new URL(request.url());
    return (
      url.pathname === "/api/insights/running" &&
      url.searchParams.get("from") === "2026-09-01" &&
      url.searchParams.get("to") === "2026-09-30"
    );
  });
  await page.goto("/running?range=custom&from=2026-09-01&to=2026-09-30");
  await custom;

  const startTime = page.locator(".insight-panel").filter({
    has: page.getByRole("heading", { name: "When you start running" }),
  });
  await expect(startTime.getByRole("alert")).toHaveText(/Could not load this chart/);
  await expect(startTime).toHaveAttribute("aria-busy", "false");

  const browserToday = await page.evaluate(() => new Intl.DateTimeFormat("en-CA").format());
  const preset = page.waitForRequest((request) => {
    const url = new URL(request.url());
    return url.pathname === "/api/insights/running" && url.searchParams.get("to") === browserToday;
  });
  await page.getByLabel("Date range").selectOption("week");
  await preset;
  // The new range fails too, once its one retry is spent.
  await expect(startTime.getByRole("button", { name: "Retry" })).toBeVisible();

  configAvailable = true;
  await startTime.getByRole("button", { name: "Retry" }).click();
  for (const name of ["Weekly running rhythm chart", "When you start running chart"]) {
    const chart = page.getByRole("figure", { name });
    await expect(chart.getByText("No readings in this period")).toBeVisible();
    await expect(chart.getByText("Show data as table")).toHaveCount(0);
    await expect(chart.locator("figcaption")).toHaveCount(0);
  }
});
test("an invalid custom range keeps its dates editable on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/sleep?range=custom&from=2026-09-30&to=2026-09-01");
  const error = page.getByRole("alert").filter({ hasText: "Choose a valid start and end date." });
  await expect(error).toBeVisible();
  await expect(page.getByLabel("Start date")).toHaveAttribute("aria-invalid", "true");
  // Charts wait for a valid range, while the calendar and the controls stay.
  await expect(page.locator(".chart-panel")).toHaveCount(0);
  await expect(page.locator(".running-calendar")).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  ).toBeTruthy();
  await page.getByLabel("Start date").fill("2026-09-01");
  await page.getByLabel("End date").fill("2026-09-30");
  await expect(error).toHaveCount(0);
  await expect(page.locator(".chart-panel").first()).toBeVisible();
  await expect(page).toHaveURL(/range=custom&from=2026-09-01&to=2026-09-30/);
});
test("the current year opens on dated cells and calendar arrows follow dates", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route("**/api/**", (route) => {
    switch (new URL(route.request().url()).pathname) {
      case "/api/overview":
        return route.fulfill({ json: { today: "2026-03-04", earliestDate: "2025-01-01" } });
      case "/api/config":
        return route.fulfill({ json: { timeZone: "UTC" } });
      case "/api/series":
        return route.fulfill({ json: { series: [] } });
      case "/api/activities":
        return route.fulfill({ json: { items: [], total: 0 } });
      default:
        return route.fulfill({ json: { configured: false } });
    }
  });
  await page.goto("/running");
  const calendar = page.getByRole("group", { name: "Running calendar" });
  const day = (date: string) => calendar.getByRole("button", { name: `${date}: No recorded run` });
  const latest = day("4 Mar 2026");
  await expect(latest).toBeInViewport();
  await page.getByLabel("Calendar year").selectOption("2026");
  await expect(latest).toBeInViewport();

  await latest.focus();
  await page.keyboard.press("ArrowRight");
  await expect(latest).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(day("25 Feb 2026")).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(day("26 Feb 2026")).toBeFocused();
  await expect(page.locator(".running-calendar").locator(".cell-readout")).toHaveText(
    "26 Feb 2026: No recorded run",
  );
});
test("mobile overview fits the viewport", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Overview", exact: true })).toBeVisible();
  const sidebar = page.getByRole("button", { name: "Collapse sidebar", exact: true });
  await expect(sidebar).toHaveAttribute("aria-expanded", "false");
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
  ).toBeTruthy();
  await sidebar.click();
  await expect(sidebar).toHaveAttribute("aria-expanded", "true");
  await page.reload();
  await expect(sidebar).toHaveAttribute("aria-expanded", "true");
});
test("API rejects invalid ranges and cross-site mutations", async ({ request }) => {
  expect(
    (await request.get("/api/series?metrics=unknown&from=2026-01-01&to=2026-01-02")).status(),
  ).toBe(400);
  expect(
    (await request.get("/api/series?metrics=sleep&from=2026-02-01&to=2026-01-02")).status(),
  ).toBe(400);
  // The proxy passes each insight endpoint through, so the backend's own validation answers.
  for (const insight of ["running?", "sleep?", "health?", "explorer?metrics=sleep&"])
    expect(
      (await request.get(`/api/insights/${insight}from=2026-02-01&to=2026-01-02`)).status(),
    ).toBe(400);
  expect((await request.get("/api/insights/daily?from=2026-01-01&to=2026-01-02")).status()).toBe(
    404,
  );
  expect(
    (
      await request.post("/api/sync", {
        data: { ifStale: true },
        headers: { Origin: "https://unrelated.example" },
      })
    ).status(),
  ).toBe(403);
  expect((await request.post("/api/sync", { data: { ifStale: true } })).status()).toBe(200);
});

const healthySync = () => ({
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
});

test("an unreachable service raises an error banner whose Retry reads the status again", async ({
  page,
}) => {
  let failing = true;
  let gets = 0;
  await page.route("**/api/sync", (route) => {
    if (route.request().method() !== "GET") return route.fulfill({ status: 202, json: {} });
    gets++;
    return failing
      ? route.fulfill({ status: 503, json: { detail: "Unavailable" } })
      : route.fulfill({ json: healthySync() });
  });
  await page.goto("/");
  const banner = page.locator('.status-banner[data-severity="error"]');
  await expect(banner).toContainText("Can't reach the analytics service", { timeout: 15000 });
  await expect(page.getByRole("alert").filter({ hasText: "Can't reach" })).toHaveCount(1);
  // The band spans the workspace above the page, outside the page's width limit.
  await expect(page.locator("main .status-banner")).toHaveCount(0);
  failing = false;
  const before = gets;
  await banner.getByRole("button", { name: "Retry" }).click();
  await expect.poll(() => gets).toBeGreaterThan(before);
  await expect(page.locator(".status-banner")).toHaveCount(0);
});

test("a failed sync job offers Retry sync, which requests a sync now", async ({ page }) => {
  const posts: unknown[] = [];
  await page.route("**/api/sync", (route) => {
    if (route.request().method() !== "GET") {
      posts.push(route.request().postDataJSON());
      return route.fulfill({ status: 202, json: {} });
    }
    return route.fulfill({
      json: { ...healthySync(), error: "Garmin rejected the API key. ".repeat(6).trim() },
    });
  });
  await page.goto("/");
  const banner = page.locator('.status-banner[data-severity="error"]');
  await expect(banner).toContainText("Garmin sync failed");
  await banner.getByRole("button", { name: "Retry sync" }).click();
  await expect.poll(() => posts).toContainEqual({ ifStale: false });
  // Long messages wrap inside the banner on a phone.
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(banner).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  ).toBeTruthy();
});

test("warnings send a missing Garmin connection to System and offer a sync for stale data", async ({
  page,
}) => {
  let sync = { ...healthySync(), configured: false };
  await page.route("**/api/sync", (route) =>
    route.request().method() !== "GET"
      ? route.fulfill({ status: 202, json: {} })
      : route.fulfill({ json: sync }),
  );
  await page.goto("/");
  const banner = page.locator('.status-banner[data-severity="warning"]');
  await expect(banner).toContainText("Garmin is not connected");
  await expect(banner.getByRole("link", { name: "Open System" })).toHaveAttribute(
    "href",
    "/system",
  );
  sync = { ...healthySync(), lastSuccess: new Date(Date.now() - 30 * 3600_000).toISOString() };
  await page.reload();
  await expect(banner).toContainText("Data may be out of date");
  // No other control on the page starts a sync, so the banner offers one.
  const posts: unknown[] = [];
  page.on("request", (request) => {
    if (request.url().endsWith("/api/sync") && request.method() === "POST")
      posts.push(request.postDataJSON());
  });
  await banner.getByRole("button", { name: "Sync now" }).click();
  await expect.poll(() => posts).toContainEqual({ ifStale: false });
});

test("System starts no sync on opening, and its Sync now starts one", async ({ page }) => {
  let busy = false;
  const posts: unknown[] = [];
  await page.route("**/api/sync", (route) => {
    if (route.request().method() !== "GET") {
      posts.push(route.request().postDataJSON());
      busy = true;
      return route.fulfill({ status: 202, json: {} });
    }
    return route.fulfill({ json: { ...healthySync(), busy } });
  });
  await page.goto("/system");
  const garmin = page
    .locator("section")
    .filter({ has: page.getByRole("heading", { name: "Garmin" }) });
  const button = garmin.getByRole("button", { name: "Sync now" });
  await expect(button).toBeEnabled();
  expect(posts).toEqual([]);
  await button.click();
  await expect.poll(() => posts).toEqual([{ ifStale: false }]);
  await expect(garmin.getByRole("button", { name: "Syncing…" })).toBeDisabled();
});
