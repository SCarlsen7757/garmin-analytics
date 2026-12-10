import { describe, expect, it } from "vitest";
import {
  doubleLineFrom,
  layoutPrint,
  maxRoutes,
  printTile,
  routePath,
  type RouteShape,
} from "./route-layout";

const route = (id: number, distanceKm = 5): RouteShape => ({
  id,
  date: "2026-12-01",
  distanceKm,
  segments: [
    [
      [-1, 0],
      [0, 1],
      [1, 0],
    ],
  ],
});

describe("routePath", () => {
  it("draws each segment separately with y up", () => {
    expect(
      routePath([
        [
          [0, 0.5],
          [1, -1],
        ],
        [
          [0.2, 0.2],
          [0.3, 0.3],
        ],
      ]),
    ).toBe("M0 -0.5L1 1M0.2 -0.2L0.3 -0.3");
  });
  it("skips segments too short to draw", () => {
    expect(routePath([[[0, 0]]])).toBe("");
  });
});

describe("layoutPrint", () => {
  const many = (n: number) => Array.from({ length: n }, (_, i) => route(i + 1, 20 - i));
  it("draws nothing without a drawable route", () => {
    expect(layoutPrint([])).toEqual([]);
    expect(layoutPrint([{ ...route(1), segments: [[[0, 0]]] }])).toEqual([]);
  });
  it("places every route once before any route returns, and at most twice", () => {
    const placed = layoutPrint(many(maxRoutes));
    const first = placed.slice(0, maxRoutes).map((p) => p.id);
    expect(new Set(first).size).toBe(maxRoutes);
    const counts = new Map<number, number>();
    for (const p of placed) counts.set(p.id, (counts.get(p.id) ?? 0) + 1);
    expect(Math.max(...counts.values())).toBeLessThanOrEqual(2);
  });
  it("keeps one run sparse", () => {
    expect(layoutPrint([route(1)]).map((p) => p.id)).toEqual([1, 1]);
  });
  it("uses only the latest routes", () => {
    const ids = new Set(layoutPrint(many(maxRoutes + 3)).map((p) => p.id));
    expect([...ids].every((id) => id <= maxRoutes)).toBe(true);
  });
  it("keeps the API's order, so its first route takes the largest place", () => {
    const placed = layoutPrint([route(3, 5), route(1, 21), route(2, 10)]);
    expect(placed.slice(0, 3).map((p) => p.id)).toEqual([3, 1, 2]);
  });
  it("wraps a shape that crosses the tile's edge onto the opposite edge", () => {
    for (const p of layoutPrint(many(maxRoutes))) {
      expect(p.copies).toContainEqual([0, 0]);
      for (const [dx, dy] of p.copies) {
        expect(Math.abs(dx) === 0 || Math.abs(dx) === printTile.width).toBe(true);
        expect(Math.abs(dy) === 0 || Math.abs(dy) === printTile.height).toBe(true);
      }
    }
    expect(layoutPrint(many(maxRoutes)).some((p) => p.copies.length > 1)).toBe(true);
  });
  it("doubles only large, clear shapes", () => {
    const placed = layoutPrint(many(maxRoutes));
    expect(placed[0].doubled).toBe(true);
    expect(placed.at(-1)!.doubled).toBe(false);
    const broken = { ...route(1), segments: [0, 1, 2].map(() => route(1).segments[0]) };
    expect(layoutPrint([broken])[0].doubled).toBe(false);
    expect(doubleLineFrom).toBeGreaterThan(0);
  });
  it("never mirrors a shape", () => {
    // A clockwise triangle stays clockwise on screen once its y is flipped for display.
    const [p] = layoutPrint([route(1)]);
    const points = [...p.d.matchAll(/[ML](-?[\d.]+) (-?[\d.]+)/g)].map((m) => [+m[1], +m[2]]);
    const [[ax, ay], [bx, by], [cx, cy]] = points;
    const screenArea = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    // In the unit square the triangle (-1,0) (0,1) (1,0) turns clockwise, so on screen (y down) the area is positive.
    expect(screenArea).toBeGreaterThan(0);
  });
});
