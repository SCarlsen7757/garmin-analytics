import { test, expect, type Page } from "@playwright/test";

// Synthetic outlines in the API's unit square; no real route.
const shape = (id: number, date: string, distanceKm: number) => ({
  id,
  date,
  distanceKm,
  segments: [
    [
      [-1, -0.2],
      [-0.4, 0.6],
      [0.3, 0.1],
      [1, 0.5],
    ],
    [
      [0.2, -0.9],
      [0.6, -0.4],
    ],
  ],
});
const routes = [
  shape(901, "2026-12-08", 12),
  shape(902, "2026-12-05", 8),
  shape(903, "2026-12-02", 5),
];

async function stubRoutes(page: Page, body: unknown = routes) {
  await page.route("**/api/routes?*", (route) => route.fulfill({ json: body }));
}

test("the sidebar prints the latest routes on data pages, not on System", async ({ page }) => {
  await stubRoutes(page);
  await page.goto("/");
  const sketch = page.locator(".sidebar .route-sketch");
  const ink = sketch.locator(".route-ink path");
  await expect(ink).not.toHaveCount(0);
  await expect(sketch).toHaveAttribute("aria-hidden", "true");
  // The print fills the whole sidebar, behind the brand, the navigation and the controls.
  const [print, sidebar] = [
    (await sketch.boundingBox())!,
    (await page.locator(".sidebar").boundingBox())!,
  ];
  expect(print.y).toBeCloseTo(sidebar.y, 0);
  expect(print.height).toBeCloseTo(sidebar.height, 0);
  const main = page.getByRole("navigation", { name: "Main" });
  await main.getByRole("link", { name: "Running" }).click();
  await expect(main.getByRole("link", { name: "Running" })).toHaveAttribute("aria-current", "page");
  await expect(ink).not.toHaveCount(0);
  await main.getByRole("link", { name: "Sleep" }).click();
  await expect(ink).not.toHaveCount(0);
  await main.getByRole("link", { name: "System" }).click();
  await expect(page.getByRole("heading", { name: "System", exact: true })).toBeVisible();
  await expect(sketch).toHaveCount(0);
});

test("the icon rail leaves the print out", async ({ page }) => {
  await stubRoutes(page);
  await page.goto("/");
  await expect(page.locator(".route-ink path")).not.toHaveCount(0);
  await page.getByRole("button", { name: "Collapse sidebar" }).click();
  await expect(page.locator(".route-sketch")).toBeHidden();
});

test("an empty route list draws nothing", async ({ page }) => {
  await stubRoutes(page, []);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Overview", exact: true })).toBeVisible();
  await expect(page.locator(".route-sketch")).toHaveCount(0);
});

test("a run page shows its outline", async ({ page }) => {
  await page.route("**/api/activities/777", (route) =>
    route.fulfill({
      json: {
        activity: {
          id: 777,
          name: "Synthetic run",
          date: "2026-12-08",
          startedAt: "2026-12-08T07:00:00Z",
          distanceKm: 12,
          durationSeconds: 3600,
          elevationM: null,
          averageHr: null,
          pace: 5,
          detailStatus: "available",
        },
        laps: [],
        samples: [],
        route: shape(777, "2026-12-08", 12),
      },
    }),
  );
  await page.goto("/running/777");
  const outline = page.locator("figure.run-outline");
  await expect(outline).toBeVisible();
  await expect(outline).toContainText("ends trimmed");
});
