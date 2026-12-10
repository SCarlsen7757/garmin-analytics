import type { Schema } from "@/lib/api";

export type RouteShape = Schema<"RouteShape">;
/** How many routes the sidebar print is made from: one for each place in the tile. */
export const maxRoutes = 10;

/** The print repeats as one tile the width of the expanded sidebar. */
export const printTile = { width: 238, height: 384 };

/** Shapes at least this long, in pixels, are drawn as two road edges instead of one hairline. */
export const doubleLineFrom = 90;

/**
 * Where the shapes sit in the tile, longest first: [long side in px, centre x, centre y, turn in degrees]. Laid out by
 * hand so the outlines interlock with about 6 px between them, and about a third run off the sidebar's edges.
 */
const slots: [number, number, number, number][] = [
  [136, 65, 49, -19],
  [125, 185, 118, -72],
  [115, 79, 181, -16],
  [100, 5, 257, 70],
  [95, 91, 309, -22],
  [78, 230, 29, 26],
  [76, 144, 238, -34],
  [70, 145, 382, 13],
  [65, 231, 329, -64],
  [48, 39, 120, 25],
];

export type PrintPlacement = {
  /** Unique within the tile. */
  key: string;
  id: number;
  /** The path in tile pixels. */
  d: string;
  /** Two road edges for a large, clear shape; one hairline for a small or broken one. */
  doubled: boolean;
  /** The offsets at which the shape is drawn, so a shape that crosses an edge wraps onto the opposite one. */
  copies: [number, number][];
};

/** An SVG path for the outline's separate segments, with north-up y flipped for the screen. */
export function routePath(segments: number[][][]) {
  return segments
    .filter((segment) => segment.length > 1)
    .map((segment) => segment.map(([x, y], i) => `${i === 0 ? "M" : "L"}${x} ${-y}`).join(""))
    .join("");
}

/**
 * The repeating print the sidebar is made from: every route once, in the order the API gives them (roundest first, so
 * straight runs take the small places), before any route returns for a second place, and never more than twice in a
 * tile. One run stays a sparse print. Shapes are turned and scaled but never mirrored, and every route gets the same
 * ink, so the print says nothing about recency or how often a route was run.
 */
export function layoutPrint(routes: RouteShape[]): PrintPlacement[] {
  const shown = routes
    .slice(0, maxRoutes)
    .filter((route) => route.segments.some((segment) => segment.length > 1));
  if (shown.length === 0) return [];
  const { width, height } = printTile;
  return slots.slice(0, shown.length * 2).map(([length, cx, cy, turn], i) => {
    const route = shown[i % shown.length];
    const angle = (turn * Math.PI) / 180;
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
    const half = length / 2;
    let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
    const parts = route.segments
      .filter((segment) => segment.length > 1)
      .map((segment) =>
        segment.map(([x, north], j) => {
          const y = -north;
          const px = cx + (x * cos - y * sin) * half;
          const py = cy + (x * sin + y * cos) * half;
          [left, top, right, bottom] = [
            Math.min(left, px),
            Math.min(top, py),
            Math.max(right, px),
            Math.max(bottom, py),
          ];
          return `${j === 0 ? "M" : "L"}${px.toFixed(1)} ${py.toFixed(1)}`;
        }),
      );
    const copies: [number, number][] = [];
    for (const dx of [-width, 0, width])
      for (const dy of [-height, 0, height])
        if (left + dx < width && right + dx > 0 && top + dy < height && bottom + dy > 0)
          copies.push([dx, dy]);
    return {
      key: `${i}-${route.id}`,
      id: route.id,
      d: parts.map((part) => part.join("")).join(""),
      doubled: length >= doubleLineFrom && route.segments.length <= 2,
      copies,
    };
  });
}
