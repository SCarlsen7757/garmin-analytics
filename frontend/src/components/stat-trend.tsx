import { useId } from "react";
import { useQuery } from "@tanstack/react-query";
import { api, unwrap } from "@/lib/api";
import { shift } from "@/lib/dates";

/**
 * Decorative curve connects observed readings without adding measurements at missing dates.
 * The 28 days span the card edge to edge: day 0 sits on the left edge and today on the right.
 * With `rollingTotal`, each day is the backend's trailing total over that many days instead, so
 * a card that shows such a total ends its curve on the card's own number.
 */
export default function StatTrend({
  metric,
  end = "",
  tone,
  rollingTotal,
}: {
  metric: string;
  end?: string;
  tone: string;
  rollingTotal?: number;
}) {
  const gradientId = useId();
  const from = end ? shift(end, -27) : "";
  const result = useQuery({
    queryKey: ["stat-trend", metric, from, end, rollingTotal],
    enabled: !!end,
    queryFn: ({ signal }) =>
      unwrap(
        api.GET("/api/series", {
          signal,
          params: {
            query: {
              metrics: metric,
              from,
              to: end,
              bucket: "day",
              comparison: "none",
              ...(rollingTotal ? { rolling: rollingTotal, rollingKind: "sum" as const } : {}),
            },
          },
        }),
      ),
  });
  if (!end) return null;
  const series = result.data?.series[0];
  const points = (rollingTotal ? series?.rolling : series?.points) ?? [];
  const values = new Map(points.map((p) => [p.date, p.value]));
  const days = Array.from({ length: 28 }, (_, i) => values.get(shift(from, i)) ?? null);
  const observed = days.filter((v): v is number => v !== null && Number.isFinite(v));
  if (!observed.length) return null;
  const min = Math.min(...observed);
  const span = Math.max(...observed) - min || 1;
  const y = (v: number) => 80 - ((v - min) / span) * 62;
  const segments: { x: number; y: number }[][] = [[]];
  days.forEach((v, i) => {
    if (v === null || !Number.isFinite(v)) return;
    segments[segments.length - 1].push({ x: i * 10, y: y(v) });
  });
  const curves = segments.map((segment) => {
    const line = segment
      .map((point, i) => {
        const previous = segment[i - 1];
        if (!previous) return `M${point.x},${point.y}`;
        const mid = (previous.x + point.x) / 2;
        return `C${mid},${previous.y} ${mid},${point.y} ${point.x},${point.y}`;
      })
      .join(" ");
    return {
      line,
      area: segment.length > 1 ? `${line} L${segment.at(-1)!.x},100 L${segment[0].x},100 Z` : "",
    };
  });
  return (
    <svg
      className={`stat-trend ${tone}`}
      viewBox="0 0 270 100"
      preserveAspectRatio="none"
      aria-hidden="true"
      focusable="false"
      data-metric={metric}
    >
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="currentColor" stopOpacity="0.3" />
          <stop offset="100%" stopColor="currentColor" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path
        className="stat-trend-area"
        d={curves.map((c) => c.area).join(" ")}
        fill={`url(#${gradientId})`}
      />
      <path
        className="stat-trend-line"
        d={curves.map((c) => c.line).join(" ")}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}
