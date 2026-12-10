"use client";
import { useId, useMemo } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { api, unwrap } from "@/lib/api";
import { layoutPrint, maxRoutes, printTile } from "@/lib/route-layout";

/**
 * The runner's routes as one repeating graphite print down the whole sidebar, behind its navigation, like the circuits
 * on a racing wheel's rim. The routes come from the whole history, one of each distinct shape, so the print does not
 * follow the page's date range. Decorative: still, hidden from assistive technology, not interactive, and never over a
 * chart.
 */
export function RouteSketch({ show }: { show: boolean }) {
  const routes = useQuery({
    queryKey: ["routes", maxRoutes],
    queryFn: () => unwrap(api.GET("/api/routes", { params: { query: { limit: maxRoutes } } })),
    enabled: show,
    // Keep the print in place while a sync refreshes it.
    placeholderData: keepPreviousData,
  });
  // Decoration never breaks the page: anything but a list of routes draws nothing.
  const list = Array.isArray(routes.data) ? routes.data : undefined;
  const placed = useMemo(() => (show && list ? layoutPrint(list) : []), [show, list]);
  const id = useId().replace(/[^\w-]/g, "");
  if (placed.length === 0) return null;
  const { width, height } = printTile;
  return (
    <div className="route-sketch" aria-hidden="true">
      <svg focusable="false">
        <defs>
          <filter id={`${id}-grain`} x="0" y="0" width="100%" height="100%">
            <feTurbulence
              type="fractalNoise"
              baseFrequency="0.7"
              numOctaves="3"
              seed="23"
              stitchTiles="stitch"
            />
            <feColorMatrix type="saturate" values="0" />
          </filter>
          <linearGradient id={`${id}-satin`} x1="0" y1="0.9" x2="1" y2="0.1">
            <stop offset="0" stopColor="#fff" stopOpacity="0" />
            <stop offset="0.47" stopColor="#fff" stopOpacity="0.03" />
            <stop offset="1" stopColor="#fff" stopOpacity="0" />
          </linearGradient>
          {/* A road-edge line: a wide stroke with a narrow centre cut out, so the sidebar shows through it. */}
          {placed
            .filter((p) => p.doubled)
            .map((p) => (
              <mask
                key={p.key}
                id={`${id}-cut-${p.key}`}
                maskUnits="userSpaceOnUse"
                x={-width}
                y={-height}
                width={width * 3}
                height={height * 3}
              >
                <rect x={-width} y={-height} width={width * 3} height={height * 3} fill="#fff" />
                <path d={p.d} className="route-cut" />
              </mask>
            ))}
          <pattern id={`${id}-print`} width={width} height={height} patternUnits="userSpaceOnUse">
            {/* One opacity for all the ink, so crossing strokes never add up to bright knots. */}
            <g className="route-ink">
              {placed.flatMap((p) =>
                p.copies.map(([dx, dy]) => (
                  <path
                    key={`${p.key}@${dx},${dy}`}
                    d={p.d}
                    transform={dx || dy ? `translate(${dx} ${dy})` : undefined}
                    className={p.doubled ? "route-double" : undefined}
                    mask={p.doubled ? `url(#${id}-cut-${p.key})` : undefined}
                  />
                )),
              )}
            </g>
            <rect
              width={width}
              height={height}
              filter={`url(#${id}-grain)`}
              className="route-grain"
            />
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill={`url(#${id}-print)`} />
        <rect width="100%" height="100%" fill={`url(#${id}-satin)`} />
      </svg>
    </div>
  );
}
