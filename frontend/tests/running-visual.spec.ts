import { test, expect } from "@playwright/test";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

// Opt-in capture of the local app. Replay the captured GET responses after edits
// so both screenshots use the same actual readings, even if a sync completes.
test("capture running page before and after", async ({ page }) => {
  test.skip(!process.env.CAPTURE_RUNNING, "Manual local visual comparison");
  test.setTimeout(120000);
  const stage = process.env.CAPTURE_RUNNING!;
  const root = path.resolve("../.local/running-review");
  await mkdir(root, { recursive: true });
  const stored: Record<string, unknown> =
    stage === "before" ? {} : JSON.parse(await readFile(path.join(root, "readings.json"), "utf8"));
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("**/api/**", async (route) => {
    const request = route.request();
    if (request.method() !== "GET") return route.fulfill({ json: { queued: false } });
    const url = new URL(request.url());
    const key = url.pathname + url.search;
    if (stored[key]) return route.fulfill({ json: stored[key] });
    // The rework splits combined metric requests. Reuse those original series.
    if (stage !== "before" && url.pathname === "/api/series") {
      const ids = url.searchParams.get("metrics")!.split(",");
      for (const [savedKey, value] of Object.entries(stored)) {
        const saved = new URL(savedKey, url.origin);
        if (saved.pathname !== url.pathname) continue;
        if (
          ["from", "to", "bucket", "comparison"].some(
            (key) => saved.searchParams.get(key) !== url.searchParams.get(key),
          )
        )
          continue;
        const body = value as { series: { metric: { id: string } }[] };
        const series = body.series.filter((s) => ids.includes(s.metric.id));
        if (series.length === ids.length) return route.fulfill({ json: { ...body, series } });
      }
    }
    const response = await route.fetch();
    expect(response.ok()).toBeTruthy();
    const json = await response.json();
    stored[key] = json;
    await route.fulfill({ json });
  });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/running");
  const ready = async () => {
    await expect(page.locator(".chart-loading")).toHaveCount(0);
    await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
    await expect(page.locator(".chart-panel canvas").first()).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
  };
  await ready();
  await page.screenshot({ path: path.join(root, `${stage}-desktop.png`), fullPage: true });
  const radar = page
    .locator(".insight-panel")
    .filter({ has: page.getByRole("heading", { name: "Weekly running rhythm", exact: true }) });
  const frequencyRadar = page
    .locator(".insight-panel")
    .filter({ has: page.getByRole("heading", { name: "When you start running", exact: true }) });
  if (stage !== "before")
    await frequencyRadar.screenshot({ path: path.join(root, `${stage}-frequency-desktop.png`) });
  if (stage !== "before")
    await radar.screenshot({ path: path.join(root, `${stage}-radar-desktop.png`) });
  if (stage !== "before")
    await page
      .getByRole("region", { name: "Individual runs", exact: true })
      .screenshot({ path: path.join(root, `${stage}-individual-runs.png`) });
  if (stage !== "before")
    await page
      .getByRole("region", { name: "Pace & heart rate", exact: true })
      .screenshot({ path: path.join(root, `${stage}-trends.png`) });
  await page.getByLabel("Date range").selectOption("quarter");
  if (stage === "before")
    await page.getByLabel("Comparison", { exact: true }).selectOption("previous");
  await ready();
  await page.screenshot({ path: path.join(root, `${stage}-quarter.png`), fullPage: true });
  if (stage !== "before")
    await page
      .locator(".chart-panel")
      .first()
      .screenshot({ path: path.join(root, `${stage}-distance.png`) });
  await page.setViewportSize({ width: 390, height: 844 });
  const collapse = page.getByRole("button", { name: "Collapse sidebar", exact: true });
  if (stage === "before") {
    if (await collapse.count()) await collapse.click();
  } else {
    await expect(collapse).toHaveAttribute("aria-expanded", "false");
  }
  await ready();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  ).toBeTruthy();
  await page.screenshot({ path: path.join(root, `${stage}-mobile.png`), fullPage: true });
  if (stage !== "before")
    await frequencyRadar.screenshot({ path: path.join(root, `${stage}-frequency-mobile.png`) });
  if (stage !== "before")
    await radar.screenshot({
      path: path.join(root, `${stage}-radar-mobile.png`),
      style: ".page-topbar { visibility: hidden !important; }",
    });
  if (stage !== "before")
    await page
      .locator(".insight-panel")
      .first()
      .screenshot({ path: path.join(root, `${stage}-mobile-insight.png`) });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.getByLabel("Date range").selectOption("year");
  if (stage === "before") await page.getByLabel("Comparison", { exact: true }).selectOption("none");
  await ready();
  await page.screenshot({ path: path.join(root, `${stage}-year.png`), fullPage: true });
  if (stage === "before") await writeFile(path.join(root, "readings.json"), JSON.stringify(stored));
  expect(errors).toEqual([]);
});
