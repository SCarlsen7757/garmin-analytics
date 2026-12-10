"use client";
import Link from "next/link";
import { useMemo } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { ArrowUpRight } from "lucide-react";
import { api, unwrap } from "@/lib/api";
import { dateLabel } from "@/lib/dates";
import { ChartError } from "@/components/echart";
import type { ChartSeries, ChartType } from "@/components/chart";
import { completeStacks } from "@/lib/chart-data";
import { Chart } from "@/components/dynamic-chart";
import type { Selection } from "@/lib/selection";
import { useMetrics } from "@/lib/use-metrics";

export function SeriesPanel({
  title,
  subtitle,
  ids,
  selection,
  type = "line",
  link,
  inverseValueAxis = false,
  linePresentation = "area",
  metricLabels,
  minutes = false,
  rolling = false,
  headingLevel = 2,
}: {
  // Defaults to the label of the charted metric.
  title?: string;
  subtitle?: string;
  ids: string;
  // Add a 7-day average over daily readings (ignored for week/month grouping).
  rolling?: boolean;
  selection: Selection;
  type?: ChartType;
  link?: string;
  inverseValueAxis?: boolean;
  linePresentation?: "area" | "plain";
  metricLabels?: Record<string, string>;
  minutes?: boolean;
  headingLevel?: 2 | 3;
}) {
  const Heading = headingLevel === 3 ? "h3" : "h2";
  const metrics = useMetrics();
  const heading = title ?? metrics.data?.find((m) => m.id === ids)?.label ?? "";
  // The backend adds the 7-day average, which needs daily readings on a line chart.
  const smooth = rolling && selection.bucket === "day" && type === "line";
  const result = useQuery({
    queryKey: ["series", ids, selection, smooth],
    enabled: !!selection.from && !!selection.to,
    queryFn: ({ signal }) =>
      unwrap(
        api.GET("/api/series", {
          signal,
          params: { query: { metrics: ids, ...selection, ...(smooth ? { rolling: 7 } : {}) } },
        }),
      ),
    // Keep the current chart on screen while a new period loads so it can animate across.
    placeholderData: keepPreviousData,
    refetchInterval: 60000,
  });
  const series = useMemo<ChartSeries[]>(
    () =>
      result.data?.series.flatMap((s) => [
        {
          name: metricLabels?.[s.metric.id] ?? s.metric.label,
          metricId: s.metric.id,
          unit: s.metric.unit,
          display: s.metric.displayKind,
          points: s.points,
        },
        ...(s.comparison.length
          ? [
              {
                name: `${metricLabels?.[s.metric.id] ?? s.metric.label} · comparison`,
                metricId: s.metric.id,
                unit: s.metric.unit,
                display: s.metric.displayKind,
                points: s.comparison,
                comparison: true,
              },
            ]
          : []),
      ]) ?? [],
    [result.data, metricLabels],
  );
  const chartSeries = useMemo(() => {
    const displayed = minutes
      ? series.map((s) =>
          s.display === "hours"
            ? {
                ...s,
                unit: "min",
                display: "number" as const,
                points: s.points.map((point) => ({
                  ...point,
                  value: point.value == null ? point.value : point.value * 60,
                })),
              }
            : s,
        )
      : series;
    if (smooth) {
      const sources = new Map(result.data?.series.map((s) => [s.metric.id, s]));
      return displayed.flatMap((s) => {
        const source = s.metricId ? sources.get(s.metricId) : undefined;
        if (s.comparison || !source) return [s];
        // Averages come in the metric's own unit, so scale them like the readings.
        const scale = minutes && source.metric.displayKind === "hours" ? 60 : 1;
        return [
          { ...s, raw: true },
          {
            ...s,
            name: `${s.name} · 7-day average`,
            points: source.rolling.map((p) => ({
              ...p,
              value: p.value == null ? p.value : p.value * scale,
            })),
          },
        ];
      });
    }
    return type === "stacked-bar" ? completeStacks(displayed) : displayed;
  }, [series, type, minutes, smooth, result.data]);
  return (
    <section className="panel chart-panel" aria-busy={result.isPending || result.isPlaceholderData}>
      <div className="panel-heading">
        <Heading>{heading}</Heading>
        {subtitle && <span>{subtitle}</span>}
        {link && (
          <Link className="icon-link" href={link} aria-label={`Explore ${heading}`}>
            <ArrowUpRight size={18} />
          </Link>
        )}
      </div>
      {result.isError ? (
        <ChartError onRetry={result.refetch} />
      ) : result.isPending ? (
        <div className="chart-loading chart-placeholder">Loading readings…</div>
      ) : (
        <Chart
          title={`${heading} chart`}
          series={chartSeries}
          type={type}
          inverseValueAxis={inverseValueAxis}
          linePresentation={rolling ? "plain" : linePresentation}
        />
      )}
      {selection.comparison !== "none" && result.data?.comparisonFrom && (
        <p className="chart-footnote">
          {type === "stacked-bar" ? "Lighter bars" : "Dashed"}:{" "}
          {dateLabel(result.data.comparisonFrom)} – {dateLabel(result.data.comparisonTo!)}. Periods
          aligned by bucket position, and edge buckets may be partial.
        </p>
      )}
    </section>
  );
}
