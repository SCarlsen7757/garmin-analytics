"use client";
import { useEffect, type CSSProperties } from "react";
import * as echarts from "echarts/core";
import { BarChart, LineChart, ScatterChart, CustomChart, RadarChart } from "echarts/charts";
import {
  GridComponent,
  TooltipComponent,
  LegendComponent,
  DataZoomComponent,
  AriaComponent,
  MarkLineComponent,
  RadarComponent,
  type TooltipComponentOption,
} from "echarts/components";
import { CanvasRenderer } from "echarts/renderers";
import { chartTheme } from "@/lib/chart-theme";
import { baseOption } from "@/lib/chart-options";
import { ChartFigure, type ChartTable } from "@/components/chart-figure";
import { ChartError, fitBars, prefersReducedMotion, useECharts } from "@/components/echart";
import { buildOption, withIds, type PlotOption } from "@/components/insights/options";
echarts.use([
  BarChart,
  LineChart,
  ScatterChart,
  CustomChart,
  RadarChart,
  RadarComponent,
  GridComponent,
  TooltipComponent,
  LegendComponent,
  DataZoomComponent,
  AriaComponent,
  MarkLineComponent,
  CanvasRenderer,
]);

export function Plot({
  title,
  option,
  hasData,
  tables,
  summary,
}: {
  title: string;
  option: PlotOption;
  hasData: boolean;
  tables: ChartTable[];
  summary?: string;
}) {
  const { ref, chartRef, refitRef } = useECharts(hasData);
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    // The theme is read once the canvas exists, and kept for rebuilds on resize.
    const theme = chartTheme();
    const base = {
      ...baseOption(theme, prefersReducedMotion(), "item"),
      grid: { left: 48, right: 24, top: 40, bottom: 45 },
    };
    let resolved = withIds({});
    function refitBars() {
      const category = resolved.xAxis as { type?: string; data?: unknown[] };
      const series = resolved.series as { id: string; type?: string }[];
      if (category?.type !== "category" || !series.every((s) => s.type === "bar")) return;
      fitBars(
        chart!,
        series.map((s) => s.id),
        chart!.getWidth() - 72,
        category.data?.length ?? 0,
        series.length,
      );
    }
    function render() {
      resolved = withIds(buildOption(option, theme, chart!.getWidth()));
      chart!.setOption(
        {
          legend: [],
          dataZoom: [],
          ...base,
          ...resolved,
          tooltip: { ...base.tooltip, ...(resolved.tooltip as TooltipComponentOption) },
        },
        { replaceMerge: ["series", "xAxis", "yAxis", "legend", "dataZoom"] },
      );
      refitBars();
    }
    render();
    // Only sized options need rebuilding on resize, while others just refit bar widths.
    refitRef.current = typeof option === "function" ? refitBars : render;
  }, [option, hasData, chartRef, refitRef]);
  return (
    <ChartFigure title={`${title} chart`} tables={tables} summary={summary}>
      {hasData ? (
        <div ref={ref} className="chart-canvas" aria-hidden="true" />
      ) : (
        <div className="chart-empty chart-placeholder">No readings in this period</div>
      )}
    </ChartFigure>
  );
}
export function Panel({
  title,
  subtitle,
  result,
  option,
  hasData,
  height = 280,
  tables = [],
  summary,
}: {
  title: string;
  subtitle?: string;
  result: {
    isLoading: boolean;
    isError: boolean;
    isPlaceholderData: boolean;
    refetch: () => unknown;
  };
  option: PlotOption;
  hasData: boolean;
  height?: number;
  tables?: ChartTable[];
  summary?: string;
}) {
  return (
    <section
      className="panel chart-panel insight-panel"
      style={{ "--chart-height": `${height}px` } as CSSProperties}
      aria-busy={!result.isError && (result.isLoading || result.isPlaceholderData)}
    >
      <div className="panel-heading">
        <h3>{title}</h3>
        {subtitle && <span>{subtitle}</span>}
      </div>
      {result.isError ? (
        <ChartError onRetry={result.refetch} />
      ) : result.isLoading ? (
        <div className="chart-loading chart-placeholder">Loading readings…</div>
      ) : (
        <Plot title={title} option={option} hasData={hasData} tables={tables} summary={summary} />
      )}
    </section>
  );
}
