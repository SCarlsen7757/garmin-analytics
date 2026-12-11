"use client";
import { terrainSpline } from "@/lib/terrain-spline";
import { useEffect, useMemo, useRef, useState } from "react";
import { keepPreviousData, useQueries, type UseQueryResult } from "@tanstack/react-query";
import { Info } from "lucide-react";
import { queries } from "@/lib/queries";
import type { DisplayKind, Schema } from "@/lib/api";
import { displayLabel, showsUnit } from "@/lib/format";

type Point = { date: string; value?: number | null };

// Isolines of a smooth field: each observed week contributes a hill whose
// height is proportional to recorded distance. No random or fabricated values.
export function terrainField(points: Point[]) {
  const max = Math.max(1, ...points.map((p) => p.value ?? 0));
  const peaks = points.map((p, i) => ({
    x: ((i + 0.5) / points.length) * 600,
    y: 155 - ((p.value ?? 0) / max) * 90,
    value: p.value == null ? 0 : p.value / max,
    angle:
      (((points[i + 1]?.value ?? p.value ?? 0) - (points[i - 1]?.value ?? p.value ?? 0)) / max) *
      0.65,
  }));
  const width = Math.max(18, 330 / Math.max(1, points.length));
  const field = (x: number, y: number) =>
    peaks.reduce((sum, p) => {
      const dx = x - p.x,
        dy = y - p.y;
      const u = dx * Math.cos(p.angle) + dy * Math.sin(p.angle);
      const v = -dx * Math.sin(p.angle) + dy * Math.cos(p.angle);
      const spread = width * (0.8 + p.value * 0.4);
      return (
        sum +
        p.value * Math.exp(-((u * u) / (spread * spread) + (v * v) / (30 + p.value * 24) ** 2) / 2)
      );
    }, 0);
  const grid = Array.from({ length: 45 }, (_, j) =>
    Array.from({ length: 121 }, (_, i) => field(i * 5, j * 5)),
  );
  return { grid, peaks };
}

export function terrainPaths(grid: number[][]) {
  const paths: string[] = [];
  // Log-spaced contours include the hills' outer slopes, so short periods
  // produce a continuous backdrop reaching the tile edges. The floor keeps
  // long flat stretches, where the field decays towards zero, from stacking
  // every level far from the hills.
  const values = grid.flat();
  const peak = Math.max(...values);
  const minimum = Math.max(Number.MIN_VALUE, Math.min(...values) * 1.01, peak * 0.01);
  const maximum = Math.max(minimum * 1.01, peak * 0.98);
  for (let contour = 0; contour < 16; contour++) {
    const level = Math.exp(
      Math.log(minimum) + ((Math.log(maximum) - Math.log(minimum)) * contour) / 15,
    );
    const segments: number[][][] = [];
    for (let j = 0; j < 44; j++)
      for (let i = 0; i < 120; i++) {
        const corners = [
          [i * 5, j * 5],
          [(i + 1) * 5, j * 5],
          [(i + 1) * 5, (j + 1) * 5],
          [i * 5, (j + 1) * 5],
        ];
        const values = [grid[j][i], grid[j][i + 1], grid[j + 1][i + 1], grid[j + 1][i]];
        const edges: number[][] = [];
        for (let k = 0; k < 4; k++) {
          const next = (k + 1) % 4;
          if (values[k] >= level === values[next] >= level) continue;
          const t = (level - values[k]) / (values[next] - values[k]);
          edges.push([
            corners[k][0] + t * (corners[next][0] - corners[k][0]),
            corners[k][1] + t * (corners[next][1] - corners[k][1]),
          ]);
        }
        for (let k = 0; k + 1 < edges.length; k += 2) segments.push([edges[k], edges[k + 1]]);
      }
    paths.push(terrainSpline(segments));
  }
  return paths;
}

const MORPH_MS = 700;

// Changing period morphs the height field itself, so contours slide, merge
// and split into the new terrain instead of cutting between two drawings.
function Contours({ points }: { points: Point[] }) {
  const hasData = points.some((p) => p.value != null);
  const target = useMemo(() => terrainField(points).grid, [points]);
  const [grid, setGrid] = useState(target);
  const shown = useRef(target);
  useEffect(() => {
    const from = shown.current;
    if (from === target) return;
    const show = (next: number[][]) => {
      shown.current = next;
      setGrid(next);
    };
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return show(target);
    const start = performance.now();
    let frame = requestAnimationFrame(function step(now) {
      const t = Math.min(1, (now - start) / MORPH_MS);
      const ease = t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2;
      show(
        t === 1 ? target : from.map((row, j) => row.map((v, i) => v + (target[j][i] - v) * ease)),
      );
      if (t < 1) frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, [target]);
  const paths = useMemo(() => (hasData ? terrainPaths(grid) : []), [grid, hasData]);
  if (!hasData) return <div className="terrain-empty">No running records in this period</div>;
  return (
    // Decorative: the totals beside it are the information.
    <figure className="terrain-figure" aria-hidden="true">
      <svg viewBox="0 0 600 220" preserveAspectRatio="none">
        <g fill="none" stroke="currentColor" strokeWidth="1.1" opacity="0.65">
          {paths.map((d, i) => (
            <path key={i} d={d} />
          ))}
        </g>
      </svg>
    </figure>
  );
}

// Opens on hover or keyboard focus via CSS, and clicking pins it open for touch.
// `open` is undefined while CSS decides, true when pinned, false when
// dismissed with Escape until the pointer or focus leaves. `aria-expanded` follows what is
// actually visible, so it also covers the hover and focus cases that CSS opens.
function TerrainInfo() {
  const [open, setOpen] = useState<boolean>();
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const dismiss = (event: KeyboardEvent) => event.key === "Escape" && setOpen(false);
    const unpin = (event: PointerEvent) =>
      !root.current?.contains(event.target as Node) && setOpen(undefined);
    document.addEventListener("keydown", dismiss);
    if (open) document.addEventListener("pointerdown", unpin);
    return () => {
      document.removeEventListener("keydown", dismiss);
      document.removeEventListener("pointerdown", unpin);
    };
  }, [open]);
  const reset = () => open === false && setOpen(undefined);
  const visible = open === true || (open !== false && (hovered || focused));
  return (
    <div
      ref={root}
      className="terrain-info"
      data-open={open}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => {
        setHovered(false);
        reset();
      }}
      onFocus={() => setFocused(true)}
      onBlur={(event) => {
        if (root.current?.contains(event.relatedTarget)) return;
        setFocused(false);
        reset();
      }}
    >
      <button
        type="button"
        className="terrain-info-button"
        aria-label="About the terrain"
        aria-expanded={visible}
        onClick={() => setOpen((value) => !value)}
      >
        <Info size={16} aria-hidden />
      </button>
      <div role="tooltip" className="terrain-info-popover">
        <p>
          Each week in the period is a hill. Its height is that week&apos;s running distance
          relative to the biggest week, so weeks without runs are flat valleys.
        </p>
        <p>
          Hills lean towards the trend between the weeks either side. They are summed into one
          height field, traced as contour lines like a topographic map, and smoothed into curves.
        </p>
      </div>
    </div>
  );
}

// The tile's two series requests as one result. A stable function, so TanStack Query reuses the combined result
// while neither request changes.
function bothSeries(results: UseQueryResult<Schema<"SeriesResponse">>[]) {
  return {
    data: results.every((r) => r.data)
      ? { series: results.flatMap((r) => r.data?.series ?? []) }
      : undefined,
    isLoading: results.some((r) => r.isLoading),
    isPlaceholderData: results.some((r) => r.isPlaceholderData),
    isError: results.some((r) => r.isError),
    refetch: () => results.forEach((r) => void r.refetch()),
  };
}

export default function TerrainSummary({
  from,
  to,
  periodLabel,
  control,
}: {
  from: string;
  to: string;
  /** The selected period's name, such as "Last 4 weeks", shown with the distance. */
  periodLabel?: string;
  /** A control for the tile's top-right corner, beside the info button, such as the period select. */
  control?: React.ReactNode;
}) {
  const result = useQueries({
    queries: ["distance,runs", "duration,elevation"].map((metrics) => ({
      ...queries.series({ metrics, from, to, bucket: "week" }),
      placeholderData: keepPreviousData,
    })),
    combine: bothSeries,
  });
  const distance = result.data?.series.find((s) => s.metric.id === "distance")?.points ?? [];
  return (
    <section className="terrain-summary" aria-busy={result.isPlaceholderData}>
      {control && <div className="terrain-control">{control}</div>}
      <TerrainInfo />
      <div className="terrain-data">
        <h2>Running summary</h2>
        {/* Distance leads; the other totals sit in a row below it. Each label follows its
            number visually, while the DOM keeps the term before its value. */}
        <dl className="period-stats">
          {(
            [
              ["distance", "Distance", "km", "number"],
              ["runs", "Runs completed", "", "number"],
              ["duration", "Time on feet", "h", "hours"],
              ["elevation", "Elevation gain", "m", "number"],
            ] as const satisfies readonly (readonly [string, string, string, DisplayKind])[]
          ).map(([id, label, unit, display]) => {
            const values =
              result.data?.series
                .find((s) => s.metric.id === id)
                ?.points.filter((p) => p.value != null) ?? [];
            const total = values.length ? values.reduce((n, p) => n + (p.value ?? 0), 0) : null;
            return (
              <div key={id}>
                <dt>
                  {label}
                  {/* The period sits with the headline total, and the row below shares it. */}
                  {id === "distance" && periodLabel && (
                    <span className="period-stats-period"> · {periodLabel}</span>
                  )}
                </dt>
                <dd>
                  {displayLabel(total, display, unit)}
                  {unit && showsUnit(display) && <small> {unit}</small>}
                </dd>
              </div>
            );
          })}
        </dl>
      </div>
      {result.isError ? (
        <div role="alert" className="terrain-empty">
          Could not load running summary.{" "}
          <button className="button button-outline" onClick={() => result.refetch()}>
            Retry
          </button>
        </div>
      ) : result.isLoading ? (
        <div className="terrain-empty">Loading running summary…</div>
      ) : (
        <Contours points={distance} />
      )}
    </section>
  );
}
