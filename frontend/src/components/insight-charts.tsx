"use client";
import { useEffect, useMemo, useRef, type CSSProperties } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import * as echarts from "echarts/core";
import {
  BarChart,
  ScatterChart,
  CustomChart,
  RadarChart,
  type CustomSeriesOption,
} from "echarts/charts";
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
import { api, unwrap, type Comparison, type Schema } from "@/lib/api";
import type { DisplayKind } from "@/lib/api";
import { dateLabel, displayLabel, shift } from "@/lib/dates";
import {
  comparisonDates,
  distribution,
  pairReadings,
  pairNextDay,
  calorieSplit,
  weekdayAverage,
  runPacePairs,
  weeklyRhythm,
  runStartWindows,
  sleepWindows,
  sleepComposition,
  stressBeforeSleep,
  weeklyHealth,
  beeswarmOffsets,
  type Reading,
  type Pair,
} from "@/lib/insight-data";
import { Button } from "@/components/ui/button";
import { barSpacing } from "@/lib/chart-data";
import { chartTheme } from "@/lib/chart-theme";
import { useTimeZoneConfig } from "@/lib/time-zone";
import { ChartFigure, type ChartTable } from "./chart";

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
type Selection = { from: string; to: string; comparison: Comparison };
type Option = echarts.EChartsCoreOption;
type PlotOption = Option | ((width: number) => Option);
type Groups<T> = { current: T[]; previous: T[] };
type Daily = Record<string, Groups<Reading>>;
type Theme = ReturnType<typeof chartTheme>;
const number = (v: number) => v.toLocaleString("en-GB", { maximumFractionDigits: 2 });
const clock = (v: number) => displayLabel(v, "clock-time");
const valueAxis = (name: string, { muted, grid, fontSize }: Theme) => ({
  type: "value",
  name,
  nameTextStyle: { color: muted, fontSize: fontSize(10) },
  axisLabel: { color: muted, fontSize: fontSize(10) },
  splitLine: { lineStyle: { color: grid, type: "dashed" } },
});

function periodTables<T>(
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

function readingPairs(first: Reading[], second: Reading[], nextDay = false) {
  const left = new Map(first.map(({ date, value }) => [date, value]));
  const right = new Map(second.map(({ date, value }) => [date, value]));
  const dates = nextDay ? [...left.keys()] : [...new Set([...left.keys(), ...right.keys()])];
  return dates.sort().map((date) => ({
    date,
    x: left.get(date),
    y: right.get(nextDay ? shift(date, 1) : date),
  }));
}

async function loadRuns(selection: { from: string; to: string }, signal: AbortSignal) {
  const items = new Map<number, Schema<"ActivitySummary">>();
  let offset = 0;
  while (true) {
    const page = await unwrap(
      api.GET("/api/activities", {
        signal,
        params: { query: { ...selection, sport: "running", offset, limit: 100 } },
      }),
    );
    page.items.forEach((item) => items.set(item.id, item));
    offset += page.items.length;
    if (!page.items.length || offset >= page.total) break;
  }
  return [...items.values()];
}

async function loadDaily(ids: string[], selection: Selection, signal: AbortSignal): Promise<Daily> {
  const result = await unwrap(
    api.GET("/api/series", {
      signal,
      params: { query: { ...selection, metrics: ids.join(","), bucket: "day" } },
    }),
  );
  return Object.fromEntries(
    result.series.map((s) => [s.metric.id, { current: s.points, previous: s.comparison }]),
  );
}

// Stable ids let ECharts match old and new series/axes so a data change animates in place.
function withIds(option: Option): Option {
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

function Plot({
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
  const ref = useRef<HTMLDivElement>(null);
  const chartRef = useRef<echarts.ECharts | null>(null);
  const renderRef = useRef<() => void>(() => {});
  // One ECharts instance per mounted canvas, and option changes go through setOption so they animate.
  useEffect(() => {
    if (!ref.current || !hasData) return;
    const chart = echarts.init(ref.current);
    chartRef.current = chart;
    const observer = new ResizeObserver(() => {
      chart.resize();
      renderRef.current();
    });
    observer.observe(ref.current);
    return () => {
      observer.disconnect();
      chart.dispose();
      chartRef.current = null;
    };
  }, [hasData]);
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    const theme = chartTheme();
    const base = {
      animation: !window.matchMedia("(prefers-reduced-motion: reduce)").matches,
      aria: { enabled: true, label: { enabled: false } },
      grid: { left: 48, right: 24, top: 40, bottom: 45 },
      tooltip: { ...theme.tooltip, renderMode: "richText", trigger: "item" },
    };
    let resolved = withIds({});
    function fitBars() {
      const category = resolved.xAxis as { type?: string; data?: unknown[] };
      const series = resolved.series as { id: string; type?: string }[];
      if (category?.type !== "category" || !series.every((s) => s.type === "bar")) return;
      const spacing = barSpacing(chart!.getWidth() - 72, category.data?.length ?? 0, series.length);
      chart!.setOption({ series: series.map((s) => ({ id: s.id, ...spacing })) });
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
      fitBars();
    }
    render();
    // Only width-dependent options need rebuilding on resize, while others just refit bar widths.
    renderRef.current = typeof option === "function" ? render : fitBars;
  }, [option, hasData]);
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

function Panel({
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
        <div role="alert" className="chart-empty chart-placeholder">
          Could not load this chart.
          <Button variant="outline" onClick={() => result.refetch()}>
            Retry
          </Button>
        </div>
      ) : result.isLoading ? (
        <div className="chart-loading chart-placeholder">Loading readings…</div>
      ) : (
        <Plot title={title} option={option} hasData={hasData} tables={tables} summary={summary} />
      )}
    </section>
  );
}

function periodLegend(compare: boolean, { muted, fontSize }: Theme) {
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

function scatter(
  groups: Groups<Pair>,
  xName: string,
  yName: string,
  color: string,
  {
    xFormat = number,
    yFormat = number,
    inverseY = false,
    readings = groups,
    headers = [xName, yName],
  }: {
    xFormat?: (value: number) => string;
    yFormat?: (value: number) => string;
    inverseY?: boolean;
    readings?: Groups<{ date: string; name?: string; x?: number | null; y?: number | null }>;
    headers?: [string, string];
  } = {},
) {
  const theme = chartTheme();
  const option: Option = {
    ...periodLegend(groups.previous.length > 0, theme),
    xAxis: {
      ...valueAxis(xName, theme),
      scale: true,
      nameLocation: "middle",
      nameGap: 28,
      axisLabel: {
        color: theme.muted,
        fontSize: theme.fontSize(10),
        formatter: xFormat,
        hideOverlap: true,
      },
    },
    yAxis: {
      ...valueAxis(yName, theme),
      nameTextStyle: { color: theme.muted, fontSize: theme.fontSize(10), align: "left" },
      inverse: inverseY,
      scale: true,
      axisLabel: { color: theme.muted, fontSize: theme.fontSize(10), formatter: yFormat },
    },
    series: [groups.current, groups.previous].map((points, i) => ({
      name: i ? "Comparison" : "Current",
      type: "scatter",
      z: i ? 1 : 2,
      symbolSize: 7,
      itemStyle: { color: i ? theme.comparison : color, opacity: i ? 0.45 : 0.8 },
      data: points.map((p) => [p.x, p.y, p.date, p.name ?? ""]),
      tooltip: {
        formatter: (params: unknown) => {
          const { value } = params as { value: [number, number, string, string] };
          return `${value[3] ? value[3] + "\n" : ""}${dateLabel(value[2])}\n${xFormat(value[0])} ${xName}\n${yFormat(value[1])} ${yName}`;
        },
      },
    })),
  };
  const count = groups.current.length + groups.previous.length;
  return {
    option,
    hasData: count > 0,
    tables: periodTables(
      readings,
      [
        { label: headers[0], format: xFormat },
        { label: headers[1], format: yFormat },
      ],
      ({ date, name, x, y }) => ({
        date,
        label: name ? `${dateLabel(date)} · ${name}` : dateLabel(date),
        values: [x, y],
      }),
    ),
    summary: `${count} observations with both readings. Each dot compares ${headers[0]} with ${headers[1]}.`,
  };
}

function histogram(
  groups: Groups<Reading>,
  unit: string,
  display: DisplayKind,
  countUnit: string,
  color: string,
) {
  const theme = chartTheme();
  const format = (value: number) =>
    display === "number" || display === "hours" ? number(value) : displayLabel(value, display);
  // Half-hour bins for durations and times of day, finer bins for pace and weight.
  const bins = distribution(
    groups.current.map((point) => point.value),
    groups.previous.map((point) => point.value),
    display === "hours" || display === "clock-time" || display === "clock-time-from-noon"
      ? 0.5
      : display === "pace" || unit === "kg"
        ? 0.1
        : 1,
  );
  const range = ({ from, to }: (typeof bins)[number]) => `${format(from)}–${format(to)}`;
  const option: Option = {
    ...periodLegend(groups.previous.length > 0, theme),
    xAxis: {
      type: "category",
      name: unit,
      nameTextStyle: { color: theme.muted, fontSize: theme.fontSize(10) },
      axisTick: { show: false },
      axisLine: { lineStyle: { color: theme.axis } },
      axisLabel: { color: theme.muted, fontSize: theme.fontSize(10), hideOverlap: true },
      data: bins.map(range),
    },
    yAxis: { ...valueAxis(countUnit, theme), minInterval: 1 },
    series: ["current", "previous"]
      .filter((_, i) => i === 0 || groups.previous.length)
      .map((key, i) => ({
        name: i ? "Comparison" : "Current",
        type: "bar",
        barCategoryGap: "12%",
        barGap: "8%",
        data: bins.map((b) => b[key as "current" | "previous"]),
        itemStyle: { color: i ? theme.comparison : color, borderRadius: [2, 2, 0, 0] },
        tooltip: {
          formatter: (params: unknown) => {
            const p = params as { dataIndex: number; value: number; seriesName: string };
            const b = bins[p.dataIndex];
            return `${format(b.from)} ≤ ${unit} < ${format(b.to)}\n${p.value} ${countUnit}${groups.previous.length ? ` · ${p.seriesName}` : ""}`;
          },
        },
      })),
  };
  return {
    option,
    hasData: bins.length > 0,
    tables: [
      {
        name: "Distribution",
        rowHeader: `Range (${unit})`,
        columns: [
          { label: `Current (${countUnit})` },
          ...(groups.previous.length ? [{ label: `Comparison (${countUnit})` }] : []),
        ],
        rows: bins.map((bin) => ({ label: range(bin), values: [bin.current, bin.previous] })),
      },
      ...periodTables(groups, [{ label: `Reading (${unit})`, format }], ({ date, value }) => ({
        date,
        label: dateLabel(date),
        values: [value],
      })),
    ],
    summary: `${bins.reduce((sum, bin) => sum + bin.current + bin.previous, 0)} ${countUnit} with readings across ${bins.length} value ranges.`,
  };
}

function sleepTimeline(data: Daily) {
  const theme = chartTheme();
  const bed = data.bedtime ?? { current: [], previous: [] };
  const wake = data.wakeTime ?? { current: [], previous: [] };
  const groups = [
    sleepWindows(bed.current, wake.current),
    sleepWindows(bed.previous, wake.previous),
  ];
  const compare = bed.previous.length > 0;
  // Align comparison nights by their position in the API's daily buckets.
  const index = [bed.current, bed.previous].map(
    (points) => new Map(points.map((p, i) => [p.date, i])),
  );
  const render =
    (group: number): NonNullable<CustomSeriesOption["renderItem"]> =>
    (params, api) => {
      const row = Number(api.value(2));
      const left = api.coord([api.value(0), row]);
      const right = api.coord([api.value(1), row]);
      const size = api.size!([0, 1]) as number[];
      const height = Math.min(16, size[1] * (compare ? 0.34 : 0.65));
      const offset = compare ? (group ? 1 : -1) * size[1] * 0.19 : 0;
      const bounds = params.coordSys as unknown as {
        x: number;
        y: number;
        width: number;
        height: number;
      };
      const shape = echarts.graphic.clipRectByRect(
        { x: left[0], y: left[1] - height / 2 + offset, width: right[0] - left[0], height },
        bounds,
      );
      return shape
        ? {
            type: "rect",
            shape,
            style: { fill: group ? theme.comparison : theme.sleep, opacity: group ? 0.5 : 0.9 },
          }
        : null;
    };
  const maxTime = Math.max(36, ...groups.flat().map((p) => p.end));
  const option: Option = {
    ...periodLegend(compare, theme),
    grid: { left: 50, right: 48, top: 20, bottom: 25 },
    xAxis: {
      ...valueAxis("", theme),
      min: 12,
      max: maxTime,
      interval: maxTime > 36 ? 6 : 4,
      axisLabel: {
        color: theme.muted,
        fontSize: theme.fontSize(10),
        formatter: clock,
        hideOverlap: true,
      },
    },
    yAxis: {
      type: "category",
      inverse: true,
      data: bed.current.map((p) => p.date),
      axisTick: { show: false },
      axisLine: { show: false },
      axisLabel: {
        color: theme.muted,
        fontSize: theme.fontSize(10),
        formatter: (date: string) => date.slice(5),
      },
    },
    dataZoom: [
      {
        type: "slider",
        yAxisIndex: 0,
        right: 4,
        width: 14,
        showDetail: false,
        filterMode: "weakFilter",
        startValue: Math.max(0, bed.current.length - 28),
        endValue: Math.max(0, bed.current.length - 1),
        borderColor: "transparent",
        fillerColor: echarts.color.modifyAlpha(theme.sleep, 0x30 / 255),
        handleStyle: { color: theme.sleep },
      },
      {
        type: "inside",
        yAxisIndex: 0,
        filterMode: "weakFilter",
        startValue: Math.max(0, bed.current.length - 28),
        endValue: Math.max(0, bed.current.length - 1),
      },
    ],
    series: groups.map((points, group) => ({
      name: group ? "Comparison" : "Current",
      type: "custom",
      itemStyle: { color: group ? theme.comparison : theme.sleep },
      renderItem: render(group),
      encode: { x: [0, 1], y: 2 },
      data: points.map((p) => [p.start, p.end, index[group].get(p.date), p.date]),
      tooltip: {
        formatter: (params: unknown) => {
          const { value } = params as { value: [number, number, number, string] };
          return `${dateLabel(value[3])}\n${clock(value[0])} – ${clock(value[1])}`;
        },
      },
    })),
  };
  return {
    option,
    hasData: groups.some((group) => group.length > 0),
    subtitle: `${groups[0].length} nights`,
    tables: periodTables(
      {
        current: readingPairs(bed.current, wake.current),
        previous: readingPairs(bed.previous, wake.previous),
      },
      [
        {
          label: "Bedtime (local time)",
          format: (value) => displayLabel(value, "clock-time-from-noon"),
        },
        { label: "Wake time (local time)", format: clock },
      ],
      ({ date, x, y }) => ({ date, label: dateLabel(date), values: [x, y] }),
    ),
    summary: `${groups[0].length} current nights with a bedtime and wake time. Dates are the mornings attributed by Garmin.`,
  };
}

function lengthSpread(data: Groups<Schema<"ActivitySummary">>) {
  const theme = chartTheme();
  const groups = [data.current, data.previous].map((runs) =>
    runs.filter((r) => Number.isFinite(r.distanceKm) && r.distanceKm > 0),
  );
  const compare = data.previous.length > 0;
  const count = compare ? 2 : 1;
  const maxDistance = Math.max(
    2,
    Math.ceil(Math.max(0, ...groups.flat().map((r) => r.distanceKm)) / 2) * 2,
  );
  const option = (width: number): Option => {
    const laneHeight = 195 / count;
    const pack = (diameter: number) =>
      groups.map((runs) =>
        beeswarmOffsets(
          runs.map((r) => r.distanceKm),
          width - 72,
          maxDistance,
          diameter,
        ),
      );
    let diameter = 10;
    let offsets = pack(diameter);
    const extent = Math.max(0, ...offsets.flat().map(Math.abs));
    if (extent > laneHeight / 2 - diameter) {
      diameter *= (laneHeight / 2 - diameter) / extent;
      offsets = pack(diameter);
    }
    return {
      ...periodLegend(compare, theme),
      xAxis: {
        ...valueAxis("km", theme),
        nameLocation: "middle",
        nameGap: 28,
        min: 0,
        max: maxDistance,
        axisLine: { show: false },
        axisTick: { show: false },
        splitLine: { show: false },
      },
      yAxis: { type: "value", min: 0, max: count, inverse: true, show: false },
      series: groups.slice(0, count).map((runs, group) => ({
        name: group ? "Comparison" : "Current",
        type: "scatter",
        symbolSize: diameter * 0.85,
        itemStyle: { color: group ? theme.comparison : theme.primary, opacity: 0.9 },
        data: runs.map((r, i) => [
          r.distanceKm,
          group + 0.5 + offsets[group][i] / laneHeight,
          r.date,
          r.name,
        ]),
        markLine: {
          silent: true,
          symbol: "none",
          label: { show: false },
          lineStyle: { color: theme.grid, type: "solid", width: 1 },
          data: [{ yAxis: group + 0.5 }],
        },
        tooltip: {
          formatter: (params: unknown) => {
            const { value } = params as { value: [number, number, string, string] };
            return value[3] + "\n" + dateLabel(value[2]) + "\n" + number(value[0]) + " km";
          },
        },
      })),
    };
  };
  return {
    option,
    hasData: groups.some((runs) => runs.length > 0),
    tables: periodTables(data, [{ label: "Distance (km)" }], (run) => ({
      date: run.date,
      label: `${dateLabel(run.date)} · ${run.name}`,
      values: [run.distanceKm > 0 ? run.distanceKm : null],
    })),
    summary: `Distance of ${groups[0].length} current runs${compare ? ` and ${groups[1].length} comparison runs` : ""}.`,
  };
}

function rhythmChart(runs: Schema<"ActivitySummary">[]) {
  const theme = chartTheme();
  const recorded = weeklyRhythm(runs);
  const totalRuns = recorded.reduce((sum, day) => sum + day.runs, 0);
  if (!totalRuns) return { option: {}, hasData: false, subtitle: "0 runs" };
  const frequency = (count: number) => (count / totalRuns) * 100;
  // Both radars use the same observations and outer scale for a fair visual comparison.
  const outer = Math.max(
    20,
    Math.ceil(Math.max(...recorded.flatMap((day) => [day.share, frequency(day.runs)])) / 10) * 10,
  );
  const days = recorded;
  // ECharts lays indicators counter-clockwise, so reverse after Monday for calendar order clockwise.
  const clockwise = [days[0], ...days.slice(1).reverse()];
  const option: PlotOption = (width) => ({
    legend: {
      bottom: 0,
      left: "center",
      textStyle: { color: theme.muted, fontSize: theme.fontSize(11) },
      data: ["Running time", "Run count"],
    },
    radar: {
      center: ["50%", "47%"],
      radius: Math.min(110, (width - 60) / 2),
      startAngle: 90,
      splitNumber: 4,
      indicator: clockwise.map((day) => ({
        name: day.name.slice(0, 3),
        min: 0,
        max: outer,
      })),
      axisName: {
        color: theme.muted,
        fontSize: theme.fontSize(11),
        lineHeight: theme.fontSize(16),
      },
      axisNameGap: 9,
      axisLine: { lineStyle: { color: theme.axis } },
      splitLine: { lineStyle: { color: theme.grid } },
      splitArea: { show: false },
    },
    tooltip: {
      confine: true,
      formatter: () =>
        days
          .map(
            (day) =>
              `${day.name}: time ${day.share.toFixed(1)}%, runs ${frequency(day.runs).toFixed(1)}%\n${displayLabel(day.seconds / 3600, "hours")} · ${day.runs} ${day.runs === 1 ? "run" : "runs"}`,
          )
          .join("\n"),
    },
    series: ["Running time", "Run count"].map((name, index) => {
      const color = index ? theme.blue : theme.primary;
      return {
        type: "radar",
        name,
        symbol: "none",
        lineStyle: { color, width: 2, type: index ? "dashed" : "solid" },
        itemStyle: { color },
        areaStyle: {
          color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
            { offset: 0, color: echarts.color.modifyAlpha(color, 0x45 / 255) },
            { offset: 1, color: echarts.color.modifyAlpha(color, 0x15 / 255) },
          ]),
        },
        data: [{ name, value: clockwise.map((day) => (index ? frequency(day.runs) : day.share)) }],
      };
    }),
  });
  return {
    option,
    hasData: true,
    subtitle: `${totalRuns} runs`,
    tables: [
      {
        rowHeader: "Weekday",
        columns: [
          { label: "Running time (h)" },
          { label: "Share of running time (%)" },
          { label: "Run count (runs)" },
          { label: "Share of runs (%)" },
        ],
        rows: days.map((day) => ({
          label: day.name,
          values: [day.seconds / 3600, day.share, day.runs, frequency(day.runs)],
        })),
      },
    ],
    summary: `${totalRuns} runs by weekday, comparing the shares of running time and run count.`,
  };
}

function startTimeChart(runs: Schema<"ActivitySummary">[], timeZone: string) {
  const theme = chartTheme();
  const windows = runStartWindows(runs, timeZone);
  const count = windows.reduce((sum, window) => sum + window.count, 0);
  if (!count) return { option: {}, hasData: false, subtitle: "0 runs" };
  const outer = Math.max(
    20,
    Math.ceil(Math.max(...windows.map((window) => window.share)) / 10) * 10,
  );
  const clockwise = [windows[0], ...windows.slice(1).reverse()];
  const option: PlotOption = (width) => ({
    radar: {
      center: ["50%", "50%"],
      radius: Math.min(116, (width - 80) / 2),
      startAngle: 90,
      splitNumber: 4,
      indicator: clockwise.map((window) => ({
        name: window.name,
        min: 0,
        max: outer,
      })),
      axisName: {
        color: theme.muted,
        fontSize: theme.fontSize(11),
        lineHeight: theme.fontSize(16),
      },
      axisNameGap: 9,
      axisLine: { lineStyle: { color: theme.axis } },
      splitLine: { lineStyle: { color: theme.grid } },
      splitArea: { show: false },
    },
    tooltip: {
      confine: true,
      formatter: () =>
        windows
          .map(
            (window) =>
              `${window.name}: ${window.count} ${window.count === 1 ? "run" : "runs"} · ${window.share.toFixed(1)}%`,
          )
          .join("\n"),
    },
    series: [
      {
        type: "radar",
        name: "Run starts",
        symbol: "none",
        lineStyle: { color: theme.warn, width: 2 },
        areaStyle: {
          color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
            { offset: 0, color: echarts.color.modifyAlpha(theme.warn, 0x65 / 255) },
            { offset: 1, color: echarts.color.modifyAlpha(theme.warn, 0x15 / 255) },
          ]),
        },
        data: [{ name: "Run starts", value: clockwise.map((window) => window.share) }],
      },
    ],
  });
  return {
    option,
    hasData: true,
    subtitle: `${count} runs`,
    tables: [
      {
        rowHeader: `Start time (${timeZone}, hours)`,
        columns: [{ label: "Run count (runs)" }, { label: "Share of runs (%)" }],
        rows: windows.map((window) => ({
          label: window.name,
          values: [window.count, window.share],
        })),
      },
    ],
    summary: `${count} runs grouped into four-hour start windows in ${timeZone}.`,
  };
}

type RunningView = "all" | "run-lengths" | "pace" | "individual" | "patterns";
function RunningInsights({
  selection,
  view = "all",
}: {
  selection: Selection;
  view?: RunningView;
}) {
  const config = useTimeZoneConfig();
  const timeZone = config.data?.timeZone;
  const result = useQuery({
    queryKey: ["series", "running-insights", selection.from, selection.to, selection.comparison],
    queryFn: async ({ signal }) => {
      const previous = comparisonDates(selection.from, selection.to, selection.comparison);
      const [current, comparison] = await Promise.all([
        loadRuns({ from: selection.from, to: selection.to }, signal),
        previous ? loadRuns(previous, signal) : Promise.resolve([]),
      ]);
      return { current, previous: comparison };
    },
    placeholderData: keepPreviousData,
    refetchInterval: 60000,
  });
  const charts = useMemo(() => {
    const theme = chartTheme();
    const data = result.data ?? { current: [], previous: [] };
    const pairs = (runs: Schema<"ActivitySummary">[]) =>
      runs.flatMap((r) =>
        r.pace != null &&
        Number.isFinite(r.pace) &&
        r.pace > 0 &&
        r.averageHr != null &&
        Number.isFinite(r.averageHr) &&
        r.averageHr > 0
          ? [{ date: r.date, name: r.name, x: r.pace, y: r.averageHr }]
          : [],
      );
    const groups = { current: pairs(data.current), previous: pairs(data.previous) };
    const observations = (
      map: (run: Schema<"ActivitySummary">) => { x?: number | null; y?: number | null },
    ) => ({
      current: data.current.map((run) => ({ date: run.date, name: run.name, ...map(run) })),
      previous: data.previous.map((run) => ({ date: run.date, name: run.name, ...map(run) })),
    });
    const positive = (value: number | null | undefined) =>
      value != null && value > 0 ? value : null;
    const paceRelationship = (measure: "distance" | "climbing", unit: string, color: string) => {
      const paired = {
        current: runPacePairs(data.current, measure),
        previous: runPacePairs(data.previous, measure),
      };
      return {
        ...scatter(paired, unit, "min/km", color, {
          yFormat: (v) => displayLabel(v, "pace"),
          inverseY: true,
          headers: [
            measure === "distance" ? "Distance (km)" : "Climbing (m ascent/km)",
            "Pace (min/km)",
          ],
          readings: observations((run) => ({
            x:
              measure === "distance"
                ? positive(run.distanceKm)
                : run.distanceKm > 0 && run.elevationM != null && run.elevationM >= 0
                  ? run.elevationM / run.distanceKm
                  : null,
            y: positive(run.pace),
          })),
        }),
        subtitle: `${paired.current.length} runs`,
      };
    };
    const lengths = data.current
      .map((r) => r.distanceKm)
      .filter((v) => Number.isFinite(v) && v > 0)
      .sort((a, b) => a - b);
    return {
      paceSubtitle: `${groups.current.length} runs`,
      lengthSubtitle: `${lengths.length} runs`,
      scatter: scatter(groups, "min/km", "bpm", theme.primary, {
        xFormat: (v) => displayLabel(v, "pace"),
        headers: ["Pace (min/km)", "Heart rate (bpm)"],
        readings: observations((run) => ({ x: positive(run.pace), y: positive(run.averageHr) })),
      }),
      distance: lengthSpread(data),
      distancePace: paceRelationship("distance", "km", theme.blue),
      climbingPace: paceRelationship("climbing", "m ascent/km", theme.warn),
      rhythm: rhythmChart(data.current),
      startTime: timeZone ? startTimeChart(data.current, timeZone) : null,
    };
  }, [result.data, timeZone]);
  return (
    <>
      {view !== "run-lengths" && view !== "patterns" && (
        <Panel
          title="Pace vs heart rate"
          subtitle={charts.paceSubtitle}
          result={result}
          {...charts.scatter}
        />
      )}
      {view !== "pace" && view !== "patterns" && (
        <Panel
          title="Run length spread"
          subtitle={charts.lengthSubtitle}
          result={result}
          {...charts.distance}
        />
      )}
      {(view === "all" || view === "individual") && (
        <>
          <Panel title="Distance vs pace" result={result} {...charts.distancePace} />
          <Panel title="Climbing per kilometre vs pace" result={result} {...charts.climbingPace} />
        </>
      )}
      {(view === "all" || view === "patterns") && (
        <>
          <Panel title="Weekly running rhythm" result={result} {...charts.rhythm} />
          <Panel
            title="When you start running"
            result={{
              isLoading: result.isLoading || config.isPending,
              isError: result.isError || config.isError,
              isPlaceholderData: result.isPlaceholderData,
              refetch: () => {
                if (config.isError) config.refetch();
                if (result.isError) result.refetch();
              },
            }}
            {...(charts.startTime ?? { option: {}, hasData: false })}
          />
        </>
      )}
    </>
  );
}

function sleepSpread(readings: Reading[]) {
  const theme = chartTheme();
  const days = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  const nights = readings.filter(
    (p): p is Reading & { value: number } =>
      p.value != null &&
      Number.isFinite(p.value) &&
      p.value > 0 &&
      Number.isFinite(new Date(`${p.date}T12:00:00Z`).getTime()),
  );
  const groups = days.map((_, weekday) =>
    nights.filter((p) => (new Date(`${p.date}T12:00:00Z`).getUTCDay() + 6) % 7 === weekday),
  );
  const maximum = Math.max(10, Math.ceil(Math.max(0, ...nights.map((p) => p.value))));
  const option: PlotOption = (width) => {
    const laneHeight = (400 - 20 - 45) / 7;
    let diameter = 8;
    const pack = () =>
      groups.map((points) =>
        beeswarmOffsets(
          points.map((p) => p.value),
          Math.max(1, width - 82),
          maximum,
          diameter,
        ),
      );
    let offsets = pack();
    for (let i = 0; i < 8; i++) {
      const extent = Math.max(0, ...offsets.flat().map(Math.abs));
      if (extent + diameter / 2 <= laneHeight * 0.42) break;
      diameter *= 0.75;
      offsets = pack();
    }
    return {
      grid: { left: 58, right: 24, top: 20, bottom: 45 },
      xAxis: {
        ...valueAxis("Hours asleep", theme),
        min: 0,
        max: maximum,
        nameLocation: "middle",
        nameGap: 28,
      },
      yAxis: {
        type: "value",
        min: 0,
        max: 7,
        interval: 0.5,
        inverse: true,
        axisLine: { show: false },
        axisTick: { show: false },
        splitLine: { show: false },
        axisLabel: {
          color: theme.muted,
          fontSize: theme.fontSize(11),
          formatter: (v: number) => (Number.isInteger(v) ? "" : days[Math.floor(v)]),
        },
      },
      series: groups.map((points, group) => ({
        type: "scatter",
        name: days[group],
        symbolSize: diameter * 0.85,
        itemStyle: { color: group >= 5 ? theme.warn : theme.sleep, opacity: 0.85 },
        data: points.map((p, i) => [p.value, group + 0.5 + offsets[group][i] / laneHeight, p.date]),
        tooltip: {
          formatter: (params: unknown) => {
            const { value } = params as { value: [number, number, string] };
            return `${dateLabel(value[2])}\n${displayLabel(value[0], "hours")} asleep`;
          },
        },
      })),
    };
  };
  return {
    option,
    hasData: nights.length > 0,
    subtitle: `${nights.length} nights`,
    tables: periodTables(
      { current: readings, previous: [] },
      [{ label: "Sleep duration (h)" }],
      ({ date, value }) => ({ date, label: dateLabel(date), values: [value] }),
    ),
    summary: `${nights.length} nights of recorded sleep duration grouped by weekday.`,
  };
}

function dailyRadar(data: Daily, page: "sleep" | "health") {
  const theme = chartTheme();
  const stages = ["light", "deep", "rem", "awake"];
  const composition = sleepComposition(stages.map((id) => data[id]?.current ?? []));
  const days = weeklyHealth(data.stress?.current ?? [], data.bodyBattery?.current ?? []);
  const sleep = page === "sleep";
  const labels = sleep
    ? ["Light", "Deep", "REM", "Awake"]
    : days.map((day) => day.name.slice(0, 3));
  // ECharts lays axes counter-clockwise, so keep calendar/stage order clockwise.
  const order = [
    0,
    ...labels
      .slice(1)
      .map((_, i) => i + 1)
      .reverse(),
  ];
  const series = sleep
    ? [{ name: "Sleep window", color: theme.sleep, values: composition.shares }]
    : [
        { name: "Average stress", color: theme.warn, values: days.map((day) => day.stress) },
        { name: "Peak Body Battery", color: theme.primary, values: days.map((day) => day.battery) },
      ];
  const option: PlotOption = (width) => ({
    legend: {
      bottom: 0,
      left: "center",
      textStyle: { color: theme.muted, fontSize: theme.fontSize(11) },
    },
    radar: {
      center: ["50%", "46%"],
      radius: Math.min(108, (width - 100) / 2),
      startAngle: 90,
      splitNumber: 4,
      indicator: order.map((i) => ({ name: labels[i], min: 0, max: 100 })),
      axisName: { color: theme.muted, fontSize: theme.fontSize(11) },
      axisNameGap: 10,
      axisLine: { lineStyle: { color: theme.axis } },
      splitLine: { lineStyle: { color: theme.grid } },
      splitArea: { show: false },
    },
    tooltip: {
      confine: true,
      formatter: () =>
        sleep
          ? labels
              .map(
                (label, i) =>
                  `${label}: ${composition.shares[i].toFixed(1)}% · ${displayLabel(composition.hours[i], "hours")}`,
              )
              .join("\n")
          : days
              .map(
                (day) =>
                  `${day.name}: stress ${number(day.stress)} · Body Battery ${number(day.battery)}\n${day.count} paired days`,
              )
              .join("\n"),
    },
    series: series.map((s, i) => ({
      type: "radar",
      name: s.name,
      symbol: "circle",
      symbolSize: 4,
      lineStyle: { color: s.color, width: 2, type: i ? "dashed" : "solid" },
      itemStyle: { color: s.color },
      areaStyle: { color: s.color, opacity: 0.12 },
      data: [{ name: s.name, value: order.map((index) => s.values[index]) }],
    })),
  });
  return {
    option,
    hasData: sleep ? composition.count > 0 : days.length >= 3,
    subtitle: sleep
      ? `${composition.count} nights`
      : `${days.reduce((sum, day) => sum + day.count, 0)} paired days`,
    tables: sleep
      ? [
          {
            rowHeader: "Stage",
            columns: [{ label: "Average duration (h)" }, { label: "Share of sleep window (%)" }],
            rows: labels.map((label, i) => ({
              label,
              values: composition.count ? [composition.hours[i], composition.shares[i]] : [],
            })),
          },
        ]
      : [
          {
            rowHeader: "Weekday",
            columns: [
              { label: "Average stress (score)" },
              { label: "Average peak Body Battery (score)" },
              { label: "Paired days (days)" },
            ],
            rows: [
              "Monday",
              "Tuesday",
              "Wednesday",
              "Thursday",
              "Friday",
              "Saturday",
              "Sunday",
            ].map((label) => {
              const day = days.find((day) => day.name === label);
              return { label, values: [day?.stress, day?.battery, day?.count ?? 0] };
            }),
          },
        ],
    summary: sleep
      ? `Average shares of light, deep, REM and awake time across ${composition.count} nights with all stages recorded.`
      : `Weekday averages for stress and peak Body Battery from ${days.reduce((sum, day) => sum + day.count, 0)} days with both readings.`,
  };
}

function calorieRadar(data: Daily) {
  const theme = chartTheme();
  const current = (id: string) => data[id]?.current ?? [];
  const split = calorieSplit(
    current("calories"),
    current("caloriesResting"),
    current("sleep"),
    current("runCalories"),
  );
  const labels = ["Sleep", "Daily living", "Activities"];
  const color = theme.health;
  const peak = Math.min(100, Math.ceil((Math.max(...split.shares) + 5) / 10) * 10);
  // ECharts lays axes counter-clockwise, so keep the labels in reading order clockwise.
  const order = [0, 2, 1];
  const option: PlotOption = (width) => ({
    radar: {
      center: ["50%", "52%"],
      radius: Math.min(100, (width - 100) / 2),
      startAngle: 90,
      splitNumber: 4,
      indicator: order.map((i) => ({ name: labels[i], min: 0, max: peak })),
      axisName: { color: theme.muted, fontSize: theme.fontSize(11) },
      axisNameGap: 10,
      axisLine: { lineStyle: { color: theme.axis } },
      splitLine: { lineStyle: { color: theme.grid } },
      splitArea: { show: false },
      axisLabel: { show: false },
    },
    tooltip: {
      confine: true,
      formatter: () =>
        labels
          .map(
            (label, i) =>
              `${label}: ${number(Math.round(split.kcal[i]))} kcal · ${split.shares[i].toFixed(1)}%`,
          )
          .join("\n"),
    },
    series: [
      {
        type: "radar",
        name: "Share of calories burned",
        symbol: "circle",
        symbolSize: 5,
        lineStyle: { color, width: 2 },
        itemStyle: { color },
        areaStyle: { color, opacity: 0.18 },
        data: [{ name: "Share of calories burned", value: order.map((i) => split.shares[i]) }],
      },
    ],
  });
  return {
    option,
    hasData: split.count > 0,
    subtitle: `Average of ${split.count} days · ${number(Math.round(split.kcal.reduce((a, b) => a + b, 0)))} kcal/day`,
    tables: [
      {
        rowHeader: "Category",
        columns: [{ label: "Average energy (kcal/day)" }, { label: "Share of energy (%)" }],
        rows: labels.map((label, i) => ({
          label,
          values: split.count ? [split.kcal[i], split.shares[i]] : [],
        })),
      },
    ],
    summary: `Average energy use across ${split.count} days, divided into sleep, daily living and activities.`,
  };
}

// Module level so the React Compiler does not mistake the `current` period for a ref.
function stressSleepChart(data: Daily) {
  const theme = chartTheme();
  const stress = data.stress?.current ?? [];
  const awake = data.awake?.current ?? [];
  const pairs = stressBeforeSleep(stress, awake);
  const chart = scatter(
    { current: pairs, previous: [] },
    "Daytime stress",
    "Awake (minutes)",
    theme.warn,
    {
      headers: ["Daytime stress (score)", "Awake the following night (minutes)"],
      readings: {
        current: readingPairs(stress, awake, true).map(({ y, ...point }) => ({
          ...point,
          y: y == null ? y : y * 60,
        })),
        previous: [],
      },
    },
  );
  const { option } = chart;
  option.tooltip = {
    confine: true,
    formatter: (params: unknown) => {
      const { value } = params as { value: [number, number, string] };
      const pair = pairs.find((p) => p.date === value[2]);
      return pair
        ? `Stress day: ${dateLabel(pair.date)}\nAverage stress: ${number(pair.x)}\nGarmin sleep date: ${dateLabel(pair.sleepDate)}\nAwake: ${number(pair.y)} minutes`
        : "";
    },
  };
  // The shared scatter helper supplies series tooltips, so override them for the two-date pairing.
  (option.series as { tooltip?: unknown }[]).forEach((series) => {
    series.tooltip = option.tooltip;
  });
  return {
    ...chart,
    subtitle: `${pairs.length} paired nights`,
  };
}

// Module level so the React Compiler does not mistake the `current` period for a ref.
function currentReadings(data: Daily | undefined, id: string) {
  return data?.[id]?.current ?? [];
}

function DailyInsights({ page, selection }: { page: "sleep" | "health"; selection: Selection }) {
  const result = useQuery({
    queryKey: [
      "series",
      "daily-insights",
      page,
      selection.from,
      selection.to,
      selection.comparison,
    ],
    queryFn: ({ signal }) =>
      loadDaily(
        page === "sleep"
          ? ["bedtime", "wakeTime", "sleep", "light", "deep", "rem", "awake", "stress"]
          : [
              "hrv",
              "restingHr",
              "sleep",
              "bodyBattery",
              "stress",
              "steps",
              "calories",
              "caloriesResting",
              "runCalories",
            ],
        selection,
        signal,
      ),
    placeholderData: keepPreviousData,
    refetchInterval: 60000,
  });
  const charts = useMemo(() => {
    const theme = chartTheme();
    const data = result.data ?? {};
    const groups = (id: string) => data[id] ?? { current: [], previous: [] };
    const values = groups(page === "sleep" ? "sleep" : "hrv");
    const dist = histogram(
      values,
      page === "sleep" ? "h" : "ms",
      page === "sleep" ? "hours" : "number",
      page === "sleep" ? "nights" : "days",
      page === "sleep" ? theme.sleep : theme.blue,
    );
    const count = values.current.filter((p) => p.value != null && Number.isFinite(p.value)).length;
    if (page === "sleep")
      return {
        first: sleepTimeline(data),
        second: { ...dist, subtitle: `${count} nights` },
      };
    return { first: dist, second: dist };
  }, [page, result.data]);
  const health = useMemo(() => {
    const theme = chartTheme();
    const data = result.data ?? {};
    const current = (id: string) => data[id]?.current ?? [];
    // Resting HR falls as HRV rises, so these two should slope down, and a point off the cloud flags an unusual day.
    const hrvHr = pairReadings(current("hrv"), current("restingHr"));
    // Garmin dates a night by the morning it ends, so same-date sleep feeds that day's Body Battery peak.
    const sleepBattery = pairReadings(current("sleep"), current("bodyBattery"));
    // Stress drains Body Battery through the day, and the recharge shows in the next day's peak.
    const stressBattery = pairNextDay(current("stress"), current("bodyBattery"));
    const steps = weekdayAverage(current("steps"));
    const stressChart = scatter(
      { current: stressBattery, previous: [] },
      "Average stress",
      "Next-day Body Battery peak",
      theme.warn,
      {
        headers: ["Average stress (score)", "Next-day Body Battery peak (score)"],
        readings: {
          current: readingPairs(current("stress"), current("bodyBattery"), true),
          previous: [],
        },
      },
    );
    const stressTooltip = {
      confine: true,
      formatter: (params: unknown) => {
        const { value } = params as { value: [number, number, string] };
        const pair = stressBattery.find((p) => p.date === value[2]);
        return pair
          ? `Stress day: ${dateLabel(pair.date)}\nAverage stress: ${number(pair.x)}\nBody Battery peak ${dateLabel(pair.nextDate)}: ${number(pair.y)}`
          : "";
      },
    };
    stressChart.option.tooltip = stressTooltip;
    (stressChart.option.series as { tooltip?: unknown }[]).forEach(
      (s) => (s.tooltip = stressTooltip),
    );
    const stepsOption: Option = {
      xAxis: {
        type: "category",
        axisTick: { show: false },
        axisLine: { lineStyle: { color: theme.axis } },
        axisLabel: { color: theme.muted, fontSize: theme.fontSize(10) },
        data: steps.map((day) => day.name),
      },
      yAxis: { ...valueAxis("steps / day", theme), min: 0 },
      series: [
        {
          type: "bar",
          barCategoryGap: "35%",
          data: steps.map((day) => day.mean),
          itemStyle: { color: theme.blue, borderRadius: [2, 2, 0, 0] },
          tooltip: {
            formatter: (params: unknown) => {
              const { dataIndex } = params as { dataIndex: number };
              const day = steps[dataIndex];
              return `${day.name}: ${day.mean == null ? "No reading" : `${number(Math.round(day.mean))} steps/day on average`}\n${day.count} days`;
            },
          },
        },
      ],
    };
    return {
      hrvHr: {
        ...scatter(
          { current: hrvHr, previous: [] },
          "Overnight HRV (ms)",
          "Resting HR (bpm)",
          theme.blue,
          {
            readings: { current: readingPairs(current("hrv"), current("restingHr")), previous: [] },
          },
        ),
        subtitle: `${hrvHr.length} paired days`,
      },
      sleepBattery: {
        ...scatter(
          { current: sleepBattery, previous: [] },
          "Sleep (h)",
          "Body Battery peak",
          theme.sleep,
          {
            headers: ["Sleep (h)", "Body Battery peak (score)"],
            readings: {
              current: readingPairs(current("sleep"), current("bodyBattery")),
              previous: [],
            },
          },
        ),
        subtitle: `${sleepBattery.length} paired days`,
      },
      stressBattery: {
        ...stressChart,
        subtitle: `${stressBattery.length} paired days`,
      },
      steps: {
        option: stepsOption,
        hasData: steps.some((day) => day.count > 0),
        subtitle: `${steps.reduce((sum, day) => sum + day.count, 0)} days`,
        tables: [
          {
            rowHeader: "Weekday",
            columns: [{ label: "Average steps (steps/day)" }, { label: "Recorded days (days)" }],
            rows: steps.map((day) => ({ label: day.name, values: [day.mean, day.count] })),
          },
        ],
        summary: `Average recorded steps by weekday across ${steps.reduce((sum, day) => sum + day.count, 0)} days.`,
      },
    };
  }, [result.data]);
  const radar = useMemo(() => dailyRadar(result.data ?? {}, page), [page, result.data]);
  const calories = useMemo(() => calorieRadar(result.data ?? {}), [result.data]);
  const spread = useMemo(() => sleepSpread(currentReadings(result.data, "sleep")), [result.data]);
  const stressSleep = useMemo(() => stressSleepChart(result.data ?? {}), [result.data]);
  if (page === "sleep")
    return (
      <>
        <Panel title="Sleep windows" height={400} result={result} {...charts.first} />
        <Panel title="Sleep duration by weekday" height={400} result={result} {...spread} />
        <Panel title="Sleep stage composition" result={result} {...radar} />
        <Panel title="Daytime stress vs following sleep" result={result} {...stressSleep} />
        <div className="panel-wide">
          <Panel title="Sleep duration distribution" result={result} {...charts.second} />
        </div>
      </>
    );
  return (
    <>
      <Panel title="HRV vs resting heart rate" height={280} result={result} {...health.hrvHr} />
      <Panel
        title="Sleep vs Body Battery peak"
        height={280}
        result={result}
        {...health.sleepBattery}
      />
      <Panel
        title="Stress vs next-day Body Battery"
        height={280}
        result={result}
        {...health.stressBattery}
      />
      <Panel title="Where calories are burned" height={280} result={result} {...calories} />
      <div className="panel-wide">
        <Panel title="Steps by weekday" height={280} result={result} {...health.steps} />
      </div>
    </>
  );
}

export function ExplorerInsight({
  metrics,
  view,
  selection,
}: {
  metrics: Schema<"MetricDefinition">[];
  view: "relationship" | "distribution";
  selection: Selection;
}) {
  const ids = metrics.map((metric) => metric.id).join(",");
  const result = useQuery({
    queryKey: ["series", "explorer-insight", ids, selection.from, selection.to],
    queryFn: ({ signal }) =>
      loadDaily(ids.split(","), { ...selection, comparison: "none" }, signal),
    enabled: metrics.length > 0,
    placeholderData: keepPreviousData,
  });
  const chart = useMemo(() => {
    const theme = chartTheme();
    const first = metrics[0];
    if (!first) return null;
    const readings = result.data?.[first.id]?.current ?? [];
    if (view === "distribution") {
      const values = readings.filter((p) => p.value != null && Number.isFinite(p.value));
      return {
        title: `${first.label} distribution`,
        subtitle: `${values.length} days`,
        ...histogram(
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
    const pairs = pairReadings(readings, result.data?.[second.id]?.current ?? []);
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
            current: readingPairs(readings, result.data?.[second.id]?.current ?? []),
            previous: [],
          },
        },
      ),
    };
  }, [metrics, result.data, view]);
  return chart ? <Panel result={result} {...chart} /> : null;
}

export default function InsightCharts({
  page,
  selection,
  view,
}: {
  page: string;
  selection: Selection;
  view?: RunningView;
}) {
  if (page === "running") return <RunningInsights selection={selection} view={view} />;
  if (page === "sleep" || page === "health")
    return <DailyInsights page={page} selection={selection} />;
  return null;
}
