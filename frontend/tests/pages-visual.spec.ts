import { test, expect } from "@playwright/test";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

test("capture chart pages", async ({ page }) => {
  test.skip(!process.env.CAPTURE_PAGES, "Manual visual review");
  test.setTimeout(120000);
  const stage = process.env.CAPTURE_PAGES!;
  const root = path.resolve("../.local/pages-review");
  await mkdir(root, { recursive: true });
  const responses: Record<string, unknown> =
    stage === "before" ? {} : JSON.parse(await readFile(path.join(root, "readings.json"), "utf8"));
  await page.route("**/api/**", async (route) => {
    if (route.request().method() !== "GET") return route.fulfill({ json: { queued: false } });
    const url = new URL(route.request().url());
    const key = url.pathname + url.search;
    if (!responses[key]) responses[key] = await (await route.fetch()).json();
    await route.fulfill({ json: responses[key] });
  });
  await page.emulateMedia({ reducedMotion: "reduce" });
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  for (const name of ["sleep", "health", "overview", "explorer"]) {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto(name === "overview" ? "/" : `/${name}`);
    if (name !== "overview") await page.getByLabel("Date range").selectOption("quarter");
    await expect(page.locator(".chart-loading")).toHaveCount(0);
    await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
    await page.screenshot({
      path: path.join(root, `${stage}-${name}-desktop.png`),
      fullPage: true,
    });
    await page.setViewportSize({ width: 390, height: 844 });
    const collapse = page.getByRole("button", { name: "Collapse sidebar", exact: true });
    if (stage === "before") {
      if (await collapse.count()) await collapse.click();
    } else {
      await expect(collapse).toHaveAttribute("aria-expanded", "false");
    }
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      .toBeTruthy();
    await page.screenshot({ path: path.join(root, `${stage}-${name}-mobile.png`), fullPage: true });
    if (stage !== "before" && name === "explorer") {
      for (const view of ["relationship", "distribution"]) {
        await page.getByLabel("View", { exact: true }).selectOption(view);
        await expect(page.locator(".insight-panel canvas")).toHaveCount(1);
        await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
        await page.screenshot({
          path: path.join(root, `${stage}-explorer-${view}-mobile.png`),
          fullPage: true,
        });
        await page.setViewportSize({ width: 1440, height: 1000 });
        await page.screenshot({
          path: path.join(root, `${stage}-explorer-${view}-desktop.png`),
          fullPage: true,
        });
        await page.setViewportSize({ width: 390, height: 844 });
      }
    }
  }
  await writeFile(path.join(root, "readings.json"), JSON.stringify(responses));
  expect(errors).toEqual([]);
});
