import { test, expect } from "@playwright/test";

for (const width of [1440, 390]) {
  test(`summary tile trends connect observed readings across gaps at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 1000 });
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.route("**/api/series?**", async (route) => {
      const url = new URL(route.request().url());
      const metric = url.searchParams.get("metrics")!;
      if (url.searchParams.get("bucket") !== "day" || metric.includes(",")) return route.continue();
      const from = url.searchParams.get("from")!;
      const date = (day: number) => {
        const d = new Date(`${from}T12:00:00Z`);
        d.setUTCDate(d.getUTCDate() + day);
        return d.toISOString().slice(0, 10);
      };
      await route.fulfill({
        json: {
          from,
          to: url.searchParams.get("to"),
          bucket: "day",
          series: [
            {
              metric: { id: metric, label: metric, unit: "", group: "health", aggregation: "mean" },
              points: [22, 23, 26, 27].map((day, i) => ({
                date: date(day),
                value: [6, 8, 7, 9][i],
              })),
              comparison: [],
            },
          ],
        },
      });
    });
    await page.goto("/");
    const cards = page.locator(".stat-grid .stat-card");
    await expect(cards).toHaveCount(4);
    await expect(cards.locator("svg.stat-trend")).toHaveCount(4);
    for (const metric of ["sleep", "restingHr", "hrv", "distance"]) {
      const chart = cards.locator(`svg[data-metric="${metric}"]`);
      await expect(chart).toHaveAttribute("aria-hidden", "true");
      await expect(chart.locator("path")).toHaveCount(2);
      const d = await chart.locator(".stat-trend-line").getAttribute("d");
      expect(d?.match(/M/g)).toHaveLength(1);
      expect(d?.match(/C/g)).toHaveLength(3);
      // Actual dates remain spaced correctly; missing dates do not become new points.
      expect(d).toContain("M228,");
      expect(d).toContain(" 278,");
    }
    await expect(cards.locator("rect, circle")).toHaveCount(0);
    for (const card of await cards.all()) {
      await expect(card.locator(".stat-value")).toBeVisible();
      await expect(card.locator(".stat-note")).toBeVisible();
    }
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    ).toBeTruthy();
    await page.screenshot({ path: `test-results/summary-trends-${width}.png`, fullPage: true });
    expect(errors).toEqual([]);
  });
}

test("missing and unavailable summary history does not invent a trend", async ({ page }) => {
  await page.route("**/api/series?**", (route) => route.fulfill({ json: { series: [] } }));
  await page.goto("/");
  await expect(page.locator(".stat-card")).toHaveCount(4);
  await expect(page.locator(".stat-trend")).toHaveCount(0);
  await page.unroute("**/api/series?**");
  await page.route("**/api/series?**", (route) => route.fulfill({ status: 503, json: {} }));
  await page.reload();
  await expect(page.locator(".stat-card .stat-value")).toHaveCount(4);
  await expect(page.locator(".stat-trend")).toHaveCount(0);
});

test("live summary tile charts render from the application API", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".stat-trend")).toHaveCount(4, { timeout: 30000 });
  await expect(page.locator(".chart-loading")).toHaveCount(0);
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 1000 });
    if (width === 390) {
      const collapse = page.getByRole("button", { name: "Collapse sidebar", exact: true });
      await expect(collapse).toHaveAttribute("aria-expanded", "false");
    }
    await page.locator(".stat-grid").screenshot({
      path: `test-results/summary-trends-live-${width}.png`,
      animations: "disabled",
    });
  }
});
