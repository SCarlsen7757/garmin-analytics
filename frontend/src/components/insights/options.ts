// Pure pieces of the insight charts. Builders describe a chart as a function of the theme, and Plot
// resolves the theme once its canvas exists, so nothing here reads the page.
import { shift } from "@/lib/dates";
import { displayLabel, formatNumber } from "@/lib/format";
import { type Reading } from "@/lib/insight-data";
import type { Option, Theme } from "@/lib/chart-options";
import type { ChartTable } from "@/components/chart-figure";

export type { Option, Theme } from "@/lib/chart-options";
// A chart's options for a theme. A sized option also depends on the chart's width, so Plot builds it
// again whenever the chart resizes; any other option only has its bar widths refitted.
export type PlotOption =
  ((theme: Theme) => Option) | { sized: (theme: Theme, width: number) => Option };
export const sized = (build: (theme: Theme, width: number) => Option): PlotOption => ({
  sized: build,
});
export function buildOption(option: PlotOption, theme: Theme, width: number) {
  return typeof option === "function" ? option(theme) : option.sized(theme, width);
}
// The theme colours a builder can be asked to draw in.
export type ThemeColor = "primary" | "sleep" | "health" | "blue" | "warn";
export type Daily = Record<string, Reading[]>;

export const number = (v: number) => formatNumber(v);
export const clock = (v: number) => displayLabel(v, "clock-time");
export const valueAxis = (name: string, { muted, grid, fontSize }: Theme) => ({
  type: "value",
  name,
  nameTextStyle: { color: muted, fontSize: fontSize(10) },
  axisLabel: { color: muted, fontSize: fontSize(10) },
  splitLine: { lineStyle: { color: grid, type: "dashed" } },
});
export function readingTable<T>(
  points: T[],
  columns: ChartTable["columns"],
  row: (point: T) => ChartTable["rows"][number],
  rowHeader = "Date",
): ChartTable {
  return { rowHeader, columns, rows: points.map(row) };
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

// ECharts lays radar indicators counter-clockwise from the top, so keep the first item there and
// reverse the rest to read them clockwise.
export const clockwise = <T>(items: readonly T[]) => [items[0], ...items.slice(1).reverse()];

// The setup the radar charts share: a four-ring radar of the given indicators centred across the
// width, a confined tooltip listing every value, and optionally a legend below.
export function radarSetup(
  theme: Theme,
  width: number,
  {
    indicator,
    tooltip,
    centerY,
    maxRadius,
    padding,
    legend,
    axisNameGap = 10,
    lineHeight,
    axisLabels = true,
  }: {
    indicator: { name: string; min: number; max: number }[];
    /** The tooltip's lines, built when it shows. */
    tooltip: () => string[];
    centerY: string;
    maxRadius: number;
    /** The width left free beside the radar, for the axis names. */
    padding: number;
    /** Shows a legend below, of the given entries or of every series. */
    legend?: true | string[];
    axisNameGap?: number;
    lineHeight?: number;
    axisLabels?: boolean;
  },
): Option {
  return {
    ...(legend && {
      legend: {
        bottom: 0,
        left: "center",
        textStyle: { color: theme.muted, fontSize: theme.fontSize(11) },
        ...(legend === true ? {} : { data: legend }),
      },
    }),
    radar: {
      center: ["50%", centerY],
      radius: Math.min(maxRadius, (width - padding) / 2),
      startAngle: 90,
      splitNumber: 4,
      indicator,
      axisName: {
        color: theme.muted,
        fontSize: theme.fontSize(11),
        ...(lineHeight && { lineHeight: theme.fontSize(lineHeight) }),
      },
      axisNameGap,
      axisLine: { lineStyle: { color: theme.axis } },
      splitLine: { lineStyle: { color: theme.grid } },
      splitArea: { show: false },
      ...(!axisLabels && { axisLabel: { show: false } }),
    },
    tooltip: { confine: true, formatter: () => tooltip().join("\n") },
  };
}
