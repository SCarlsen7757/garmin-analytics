"use client";
import { useMemo } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { api, unwrap, type Schema } from "@/lib/api";
import { displayLabel } from "@/lib/format";
import { chartTheme } from "@/lib/chart-theme";
import type { InsightSelection } from "@/lib/selection";
import { number, readingPairs, daily, Panel } from "@/components/insights/plot";
import { scatter, histogram } from "@/components/insights/charts";

export function ExplorerInsight({
  metrics,
  view,
  selection,
}: {
  metrics: Schema<"MetricDefinition">[];
  view: "relationship" | "distribution";
  selection: InsightSelection;
}) {
  const ids = metrics.map((metric) => metric.id).join(",");
  const result = useQuery({
    queryKey: ["series", "explorer-insight", ids, selection.from, selection.to],
    queryFn: async ({ signal }) => {
      const insights = await unwrap(
        api.GET("/api/insights/explorer", {
          signal,
          params: { query: { metrics: ids, from: selection.from, to: selection.to } },
        }),
      );
      return { insights, data: daily(insights.readings) };
    },
    enabled: metrics.length > 0,
    placeholderData: keepPreviousData,
  });
  const chart = useMemo(() => {
    const theme = chartTheme();
    const first = metrics[0];
    if (!first) return null;
    const data = result.data?.data ?? {};
    const readings = data[first.id]?.current ?? [];
    if (view === "distribution") {
      const values = readings.filter((p) => p.value != null && Number.isFinite(p.value));
      return {
        title: `${first.label} distribution`,
        subtitle: `${values.length} days`,
        ...histogram(
          result.data?.insights.distribution ?? [],
          { current: readings, previous: [] },
          first.unit,
          first.displayKind,
          "days",
          theme.blue,
        ),
      };
    }
    const second = metrics[1];
    if (!second) return null;
    const pairs = result.data?.insights.pairs ?? [];
    return {
      title: `${first.label} vs ${second.label}`,
      subtitle: `${pairs.length} paired days`,
      ...scatter(
        { current: pairs, previous: [] },
        `${first.label} (${first.unit})`,
        `${second.label} (${second.unit})`,
        theme.primary,
        {
          xFormat: (value) =>
            first.displayKind === "number" || first.displayKind === "hours"
              ? number(value)
              : displayLabel(value, first.displayKind),
          yFormat: (value) =>
            second.displayKind === "number" || second.displayKind === "hours"
              ? number(value)
              : displayLabel(value, second.displayKind),
          inverseY: second.id === "pace",
          readings: {
            current: readingPairs(readings, data[second.id]?.current ?? []),
            previous: [],
          },
        },
      ),
    };
  }, [metrics, result.data, view]);
  return chart ? <Panel result={result} {...chart} /> : null;
}
