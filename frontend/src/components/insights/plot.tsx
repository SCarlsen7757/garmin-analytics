"use client";
import { useEffect, type CSSProperties } from "react";
import * as echarts from "echarts/core";
import { BarChart, ScatterChart, CustomChart, RadarChart } from "echarts/charts";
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
import { type Schema } from "@/lib/api";
import { shift } from "@/lib/dates";
import { displayLabel, formatNumber } from "@/lib/format";
import { type Reading } from "@/lib/insight-data";
import { chartTheme } from "@/lib/chart-theme";
import { ChartFigure, type ChartTable } from "@/components/chart";
import { ChartError, fitBars, prefersReducedMotion, useECharts } from "@/components/echart";
echarts.use([
  BarChart,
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

export type Option = echarts.EChartsCoreOption;
export type PlotOption = Option | ((width: number) => Option);
export type Groups<T> = { current: T[]; previous: T[] };
export type Daily = Record<string, Groups<Reading>>;
export type Theme = ReturnType<typeof chartTheme>;
export const number = (v: number) => formatNumber(v);
export const clock = (v: number) => displayLabel(v, "clock-time");
export const valueAxis = (name: string, { muted, grid, fontSize }: Theme) => ({
  type: "value",
  name,
  nameTextStyle: { color: muted, fontSize: fontSize(10) },
  axisLabel: { color: muted, fontSize: fontSize(10) },
  splitLine: { lineStyle: { color: grid, type: "dashed" } },
});
export function periodTables<T>(
  { current, previous }: Groups<T>,
  columns: ChartTable["columns"],
  row: (point: T) => ChartTable["rows"][number],
  rowHeader = "Date",
): ChartTable[] {
  return [current, previous].map((points, index) => ({
    name: previous.length ? (index ? "Comparison" : "Current") : undefined,
    rowHeader,
    columns,
    rows: points.map(row),
  }));
}
export function readingPairs(first: Reading[], second: Reading[], nextDay = false) {
  const left = new Map(first.map(({ date, value }) => [date, value]));
  const right = new Map(second.map(({ date, value }) => [date, value]));
  const dates = nextDay ? [...left.keys()] : [...new Set([...left.keys(), ...right.keys()])];
  return dates.sort().map((date) => ({
    date,
    x: left.get(date),
    y: right.get(nextDay ? shift(date, 1) : date),
  }));
}
// The insight endpoints send each metric's readings; charts read them as current and previous periods.
export function daily(readings: Record<string, Schema<"MetricReadings">>): Daily {
  return Object.fromEntries(
    Object.entries(readings).map(([id, r]) => [id, { current: r.current, previous: r.comparison }]),
  );
}
// Stable ids let ECharts match old and new series/axes so a data change animates in place.
export function withIds(option: Option): Option {
  const tag = (value: unknown, prefix: string) =>
    Array.isArray(value)
      ? value.map((item, i) => ({ id: `${prefix}-${i}`, ...item }))
      : value && { id: `${prefix}-0`, ...value };
  return {
    ...option,
    xAxis: tag(option.xAxis, "x"),
    yAxis: tag(option.yAxis, "y"),
    series: tag(option.series, "series"),
  };
}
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
    const theme = chartTheme();
    const base = {
      animation: !prefersReducedMotion(),
      aria: { enabled: true, label: { enabled: false } },
      grid: { left: 48, right: 24, top: 40, bottom: 45 },
      tooltip: { ...theme.tooltip, renderMode: "richText", trigger: "item" },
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
      resolved = withIds(typeof option === "function" ? option(chart!.getWidth()) : option);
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
    // Only width-dependent options need rebuilding on resize, while others just refitRef bar widths.
    refitRef.current = typeof option === "function" ? render : refitBars;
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
export function periodLegend(compare: boolean, { muted, fontSize }: Theme) {
  return compare
    ? {
        legend: {
          data: ["Current", "Comparison"],
          top: 0,
          left: 0,
          textStyle: { color: muted, fontSize: fontSize(11) },
          itemWidth: 12,
          itemHeight: 6,
        },
      }
    : {};
}
