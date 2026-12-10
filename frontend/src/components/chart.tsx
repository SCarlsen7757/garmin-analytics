"use client";
import { useEffect, useId, useMemo, useRef, type ReactNode } from "react";
import * as echarts from "echarts/core";
import { LineChart, BarChart } from "echarts/charts";
import {
  GridComponent,
  TooltipComponent,
  LegendComponent,
  DataZoomComponent,
  AriaComponent,
} from "echarts/components";
import { CanvasRenderer } from "echarts/renderers";
import { barSpacing, gapSegments, metricColor } from "@/lib/chart-data";
import { chartTheme } from "@/lib/chart-theme";
import type { DisplayKind } from "@/lib/api";
import { dateLabel } from "@/lib/dates";
import { dateAxisLabeler, displayLabel, formatNumber, timeAxisLabelTemplate } from "@/lib/format";
import { fitBars, prefersReducedMotion, useECharts } from "./echart";
echarts.use([
  LineChart,
  BarChart,
  GridComponent,
  TooltipComponent,
  LegendComponent,
  DataZoomComponent,
  AriaComponent,
  CanvasRenderer,
]);
export type ChartSeries = {
  name: string;
  metricId?: string;
  unit: string;
  // How values are formatted; plain numbers when left out.
  display?: DisplayKind;
  points: { date: string; value?: number | null; recordedAt?: string | null }[];
  pointLabel?: string;
  comparison?: boolean;
  axis?: number;
  // Daily readings drawn faintly behind a rolling-average trend line.
  raw?: boolean;
};
export type ChartType = "line" | "bar" | "stacked-bar";

export type ChartTable = {
  name?: string;
  rowHeader: string;
  columns: { label: string; format?: (value: number) => string }[];
  rows: { label: string; date?: string; values: (number | null | undefined)[] }[];
};

const tableLimit = 60;
const hasReading = (value: number | null | undefined): value is number =>
  value != null && Number.isFinite(value);

function describeTable(table: ChartTable) {
  const { rows, columns } = table;
  let first: string | undefined;
  let last: string | undefined;
  for (const { date } of rows) {
    if (!date) continue;
    if (!first || date < first) first = date;
    if (!last || date > last) last = date;
  }
  const dateRange =
    first && last
      ? `First date ${dateLabel(first)}, last date ${dateLabel(last)}.`
      : `First ${table.rowHeader.toLowerCase()} ${rows[0].label}, last ${table.rowHeader.toLowerCase()} ${rows.at(-1)?.label}.`;
  const ranges = columns.map(({ label, format = formatNumber }, index) => {
    let min = Infinity;
    let max = -Infinity;
    let missing = 0;
    for (const row of rows) {
      const value = row.values[index];
      if (hasReading(value)) {
        min = Math.min(min, value);
        max = Math.max(max, value);
      } else {
        missing++;
      }
    }
    return `${label}: ${missing} missing. Minimum ${min === Infinity ? "No reading" : format(min)}, maximum ${max === -Infinity ? "No reading" : format(max)}.`;
  });
  return [table.name, `${rows.length} points.`, dateRange, ...ranges].filter(Boolean).join(" ");
}

export function ChartFigure({
  title,
  tables,
  summary,
  children,
}: {
  title: string;
  tables: ChartTable[];
  summary?: string;
  children: ReactNode;
}) {
  const id = useId();
  const { short, description } = useMemo(() => {
    const short = tables.filter(({ rows }) => rows.length > 0 && rows.length <= tableLimit);
    const description = tables
      .filter(({ rows }) => rows.length > tableLimit)
      .map(describeTable)
      .join(" ");
    return { short, description };
  }, [tables]);
  return (
    <figure
      className="chart-figure"
      aria-label={title}
      aria-describedby={
        [summary && `${id}-caption`, description && `${id}-description`]
          .filter(Boolean)
          .join(" ") || undefined
      }
    >
      {summary && (
        <figcaption className="visually-hidden" id={`${id}-caption`}>
          {summary}
        </figcaption>
      )}
      {children}
      {description && (
        <p className="visually-hidden" id={`${id}-description`}>
          {description}
        </p>
      )}
      {short.length > 0 && (
        <details className="chart-data">
          <summary>Show data as table</summary>
          {short.map(({ name, rowHeader, columns, rows }, index) => (
            <div className="table-scroll" key={index}>
              <table>
                <caption>{name ? `${title} · ${name}` : title}</caption>
                <thead>
                  <tr>
                    <th scope="col">{rowHeader}</th>
                    {columns.map(({ label }) => (
                      <th scope="col" key={label}>
                        {label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map(({ label, values }, index) => (
                    <tr key={index}>
                      <th scope="row">{label}</th>
                      {columns.map(({ label, format = formatNumber }, i) => (
                        <td key={label}>
                          {hasReading(values[i]) ? format(values[i]) : "No reading"}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
        </details>
      )}
    </figure>
  );
}

export default function Chart({
  series,
  type = "line",
  title = series.map((s) => s.name).join(" and ") + " chart",
  inverseValueAxis = false,
  linePresentation = "area",
  scaleValueAxis = type === "line",
}: {
  series: ChartSeries[];
  type?: ChartType;
  title?: string;
  inverseValueAxis?: boolean;
  linePresentation?: "area" | "plain";
  // Fit the value axis to the data instead of starting at zero.
  scaleValueAxis?: boolean;
}) {
  const labelsKeyRef = useRef("");
  const hasData = series.some((s) => s.points.some((p) => p.value != null));
  // A new chart instance starts zoomed out, so it forgets the labels the old one showed.
  const { ref, chartRef, refitRef } = useECharts(hasData, {
    refitOnZoom: true,
    onDispose: () => {
      labelsKeyRef.current = "";
    },
  });
  const tables = useMemo<ChartTable[]>(
    () =>
      series.map((s) => ({
        name: series.length > 1 ? s.name : undefined,
        rowHeader: s.pointLabel ?? "Date",
        columns: [
          {
            label: s.unit ? `${s.name} (${s.unit})` : s.name,
            format:
              s.display && s.display !== "number"
                ? (value) => displayLabel(value, s.display!)
                : undefined,
          },
        ],
        rows: s.points.map((p) => ({
          label: p.date,
          date: (p.recordedAt ?? p.date).match(/^\d{4}-\d{2}-\d{2}/)?.[0],
          values: [p.value],
        })),
      })),
    [series],
  );
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    const units = [...new Set(series.filter((s) => !s.comparison).map((s) => s.unit))];
    const axisDisplay = (unit: string) => series.find((s) => s.unit === unit)?.display ?? "number";
    const labels = series[0]?.points.map((p) => p.date) ?? [];
    const stacked = type === "stacked-bar";
    const barGroups = stacked
      ? series.some((s) => s.comparison)
        ? 2
        : 1
      : series.filter((s) => !s.comparison).length;
    const plotWidth = () => chart.getWidth() - 48 - (units.length > 1 ? 55 : 20);
    const spacing = (count: number) => barSpacing(plotWidth(), count, barGroups);
    // A new period starts fully zoomed out, while a refresh of the same period keeps the zoom.
    const labelsKey = labels.join("|");
    const zoomReset = labelsKey !== labelsKeyRef.current ? { start: 0, end: 100 } : {};
    labelsKeyRef.current = labelsKey;
    // Dated lines sit on a time axis so a new period stretches and squeezes the existing line:
    // ECharts starts each added point at its own date on the old axis. A category axis only knows
    // positions, so points would start wherever that index used to be and the line would zig-zag.
    const timeAxis =
      type === "line" && labels.length > 0 && labels.every((l) => /^\d{4}-\d{2}-\d{2}/.test(l));
    const theme = chartTheme();
    const options = {
      animation: !prefersReducedMotion(),
      animationDuration: prefersReducedMotion() ? 0 : 300,
      color: [theme.primary, theme.sleep, theme.warn, theme.blue],
      aria: { enabled: true, label: { enabled: false } },
      grid: { left: 48, right: units.length > 1 ? 55 : 20, top: 40, bottom: 57 },
      legend: {
        type: stacked ? "scroll" : "plain",
        pageTextStyle: { color: theme.muted, fontSize: theme.fontSize(12) },
        pageIconColor: theme.muted,
        data: series.map((s) => s.name),
        top: 0,
        left: 0,
        icon: "roundRect",
        itemWidth: 13,
        itemHeight: 4,
        textStyle: { color: theme.muted, fontFamily: "inherit", fontSize: theme.fontSize(11) },
      },
      tooltip: {
        ...theme.tooltip,
        trigger: "axis",
        renderMode: "richText",
        valueFormatter: (v: number) => (typeof v === "number" ? v.toFixed(1) : "No reading"),
      },
      xAxis: timeAxis
        ? {
            id: "chart-x-time",
            type: "time",
            splitNumber: 5,
            axisLine: { lineStyle: { color: theme.axis } },
            axisTick: { show: false },
            splitLine: { show: false },
            axisLabel: {
              color: theme.muted,
              fontSize: theme.fontSize(10),
              formatter: timeAxisLabelTemplate(labels),
              hideOverlap: true,
            },
            // The axis tooltip header comes from this label, so keep it a plain date like the category axis.
            axisPointer: {
              label: {
                formatter: ({ value }: { value: number }) =>
                  echarts.time.format(value, "{yyyy}-{MM}-{dd}", false),
              },
            },
          }
        : {
            id: "chart-x-category",
            type: "category",
            data: labels,
            boundaryGap: type !== "line",
            axisLine: { lineStyle: { color: theme.axis } },
            axisTick: { show: false },
            axisLabel: {
              color: theme.muted,
              fontSize: theme.fontSize(10),
              formatter: dateAxisLabeler(labels),
              hideOverlap: true,
            },
          },
      yAxis: (units.length ? units : [""]).map((unit, i) => ({
        id: "chart-y-" + i,
        type: "value",
        position: i ? "right" : "left",
        scale: scaleValueAxis,
        min: unit === "score" ? 0 : undefined,
        max: unit === "score" ? 100 : undefined,
        inverse: inverseValueAxis,
        minInterval: unit === "runs" ? 1 : undefined,
        name: unit,
        nameTextStyle: { color: theme.muted, fontSize: theme.fontSize(10) },
        splitLine: { show: i === 0, lineStyle: { color: theme.grid, type: "dashed" } },
        axisLabel: {
          color: theme.muted,
          fontSize: theme.fontSize(10),
          formatter: (v: number) =>
            axisDisplay(unit) !== "number"
              ? displayLabel(v, axisDisplay(unit))
              : formatNumber(v, 1),
        },
      })),
      dataZoom: [
        { type: "inside", ...zoomReset },
        {
          type: "slider",
          ...zoomReset,
          height: 14,
          bottom: 0,
          borderColor: "transparent",
          backgroundColor: theme.cssColor("--chart-zoom-background"),
          fillerColor: echarts.color.modifyAlpha(theme.primary, 0x20 / 255),
          dataBackground: {
            lineStyle: { color: theme.comparison },
            areaStyle: { color: theme.axis },
          },
          selectedDataBackground: {
            lineStyle: { color: theme.primary },
            areaStyle: { color: echarts.color.modifyAlpha(theme.primary, 0x30 / 255) },
          },
          handleStyle: { color: theme.primary },
          showDetail: false,
          moveHandleSize: 0,
        },
      ],
      series: series.flatMap((s, index) => {
        const values = labels.map((_, index) => s.points[index]?.value ?? null);
        const color = metricColor(s.metricId ?? s.name, theme.cssColor);
        const gaps = type === "line" && !s.raw ? gapSegments(values) : [];
        // Ids follow the series and points are named by date, so ECharts morphs each series into
        // its own new data rather than into whichever series or point shares its index.
        const seriesKey = (o: ChartSeries) =>
          `${o.metricId ?? o.name}${o.comparison ? ":comparison" : ""}${o.raw ? ":raw" : ""}`;
        const key = seriesKey(s);
        const repeat = series.slice(0, index).filter((o) => seriesKey(o) === key);
        const id = `series:${key}${repeat.length ? `:${repeat.length}` : ""}`;
        const named = (data: (number | null)[]) =>
          data.map((value, index) => ({
            name: labels[index],
            value: timeAxis ? [labels[index], value] : value,
          }));
        return [
          {
            id,
            name: s.name,
            type: stacked ? "bar" : s.comparison ? "line" : type,
            stack: stacked ? (s.comparison ? "comparison" : "current") : undefined,
            yAxisIndex: Math.max(0, units.indexOf(s.unit)),
            data: named(values),
            encode: timeAxis ? { x: 0, y: 1, tooltip: 1 } : undefined,
            // Faint daily readings stay joined across days without a reading (e.g. no weigh-in).
            connectNulls: !!s.raw,
            showSymbol: !!s.raw,
            symbol: s.raw ? "circle" : "none",
            symbolSize: 3,
            smooth: linePresentation === "plain" ? false : 0.3,
            smoothMonotone: "x",
            lineStyle: {
              color,
              width: s.raw ? 1 : s.comparison ? 1.5 : 2.5,
              type: s.comparison ? "dashed" : "solid",
              opacity: s.raw ? 0.4 : s.comparison ? 0.55 : 1,
            },
            itemStyle: {
              opacity: stacked && s.comparison ? 0.4 : 1,
              color:
                s.comparison || s.raw || stacked || type === "bar"
                  ? color
                  : new echarts.graphic.LinearGradient(0, 0, 0, 1, [
                      { offset: 0, color },
                      { offset: 1, color: echarts.color.modifyAlpha(color, 0x35 / 255) },
                    ]),
              borderRadius: stacked ? 0 : [3, 3, 0, 0],
            },
            areaStyle:
              type === "line" && !s.comparison && linePresentation === "area"
                ? {
                    origin: inverseValueAxis ? "end" : "auto",
                    color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
                      { offset: 0, color: echarts.color.modifyAlpha(color, 0x80 / 255) },
                      { offset: 1, color: echarts.color.modifyAlpha(color, 0x05 / 255) },
                    ]),
                  }
                : undefined,
            ...spacing(labels.length),

            tooltip: {
              valueFormatter: (v: number | null) =>
                v == null
                  ? "No reading"
                  : displayLabel(v, s.display ?? "number", s.unit) + " " + s.unit,
            },
          },
          ...gaps.map((gap) => ({
            // Labels can repeat (two samples rounding to the same distance), so key gaps by position.
            id: `${id}:gap:${gap.from}`,
            name: s.name,
            type: "line",
            yAxisIndex: Math.max(0, units.indexOf(s.unit)),
            data: named(gap.data),
            encode: timeAxis ? { x: 0, y: 1 } : undefined,
            connectNulls: true,
            showSymbol: false,
            silent: true,
            lineStyle: {
              color: theme.comparison,
              width: 1.5,
              type: "dotted",
              opacity: s.comparison ? 0.55 : 1,
            },
            tooltip: { show: false },
            emphasis: { disabled: true },
          })),
        ];
      }),
    };
    chart.setOption(options, { replaceMerge: ["series", "xAxis", "yAxis"] });
    // Bars fill the zoomed-in part of the axis evenly.
    refitRef.current = () => {
      if (type === "line") return;
      const zoom = (
        chart.getOption().dataZoom as { start?: number; end?: number }[] | undefined
      )?.[0];
      const visibleCount = Math.max(
        1,
        Math.ceil((labels.length * ((zoom?.end ?? 100) - (zoom?.start ?? 0))) / 100),
      );
      fitBars(
        chart,
        options.series.map((s) => s.id),
        plotWidth(),
        visibleCount,
        barGroups,
      );
    };
    refitRef.current();
  }, [
    series,
    type,
    inverseValueAxis,
    linePresentation,
    scaleValueAxis,
    hasData,
    chartRef,
    refitRef,
  ]);
  return (
    <ChartFigure title={title} tables={tables}>
      {hasData ? (
        <div ref={ref} className="chart-canvas" aria-hidden="true" />
      ) : (
        <div className="chart-empty chart-placeholder">
          <span className="empty-spark">∿</span>
          <strong>No readings in this period</strong>
          <span>Try a wider date range, or wait for your Garmin sync.</span>
        </div>
      )}
    </ChartFigure>
  );
}
