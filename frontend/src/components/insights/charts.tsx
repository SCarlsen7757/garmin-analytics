"use client";
import { type Schema } from "@/lib/api";
import type { DisplayKind } from "@/lib/api";
import { dateLabel } from "@/lib/dates";
import { displayLabel } from "@/lib/format";
import { type Reading, type Pair } from "@/lib/insight-data";
import { chartTheme } from "@/lib/chart-theme";
import { Option, number, valueAxis, readingTable } from "@/components/insights/plot";

export function scatter(
  points: Pair[],
  xName: string,
  yName: string,
  color: string,
  {
    xFormat = number,
    yFormat = number,
    inverseY = false,
    readings = points,
    headers = [xName, yName],
    describe,
  }: {
    xFormat?: (value: number) => string;
    yFormat?: (value: number) => string;
    inverseY?: boolean;
    readings?: { date: string; name?: string; x?: number | null; y?: number | null }[];
    headers?: [string, string];
    /** The tooltip for the point of a date, in place of its two values. */
    describe?: (date: string) => string;
  } = {},
) {
  const theme = chartTheme();
  const option: Option = {
    ...(describe ? { tooltip: { confine: true } } : {}),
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
    series: [
      {
        type: "scatter",
        symbolSize: 7,
        itemStyle: { color, opacity: 0.8 },
        data: points.map((p) => [p.x, p.y, p.date, p.name ?? ""]),
        tooltip: {
          formatter: (params: unknown) => {
            const { value } = params as { value: [number, number, string, string] };
            if (describe) return describe(value[2]);
            return `${value[3] ? value[3] + "\n" : ""}${dateLabel(value[2])}\n${xFormat(value[0])} ${xName}\n${yFormat(value[1])} ${yName}`;
          },
        },
      },
    ],
  };
  const count = points.length;
  return {
    option,
    hasData: count > 0,
    tables: [
      readingTable(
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
    ],
    summary: `${count} observations with both readings. Each dot compares ${headers[0]} with ${headers[1]}.`,
  };
}
// The backend bins the readings; the readings themselves supply the per-reading table.
export function histogram(
  bins: Schema<"DistributionBin">[],
  readings: Reading[],
  unit: string,
  display: DisplayKind,
  countUnit: string,
  color: string,
) {
  const theme = chartTheme();
  const format = (value: number) =>
    display === "number" || display === "hours" ? number(value) : displayLabel(value, display);
  const range = ({ from, to }: (typeof bins)[number]) => `${format(from)}–${format(to)}`;
  const option: Option = {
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
    series: [
      {
        type: "bar",
        barCategoryGap: "12%",
        data: bins.map((b) => b.count),
        itemStyle: { color, borderRadius: [2, 2, 0, 0] },
        tooltip: {
          formatter: (params: unknown) => {
            const p = params as { dataIndex: number; value: number };
            const b = bins[p.dataIndex];
            return `${format(b.from)} ≤ ${unit} < ${format(b.to)}\n${p.value} ${countUnit}`;
          },
        },
      },
    ],
  };
  return {
    option,
    hasData: bins.length > 0,
    tables: [
      {
        name: "Distribution",
        rowHeader: `Range (${unit})`,
        columns: [{ label: `Count (${countUnit})` }],
        rows: bins.map((bin) => ({ label: range(bin), values: [bin.count] })),
      },
      readingTable(readings, [{ label: `Reading (${unit})`, format }], ({ date, value }) => ({
        date,
        label: dateLabel(date),
        values: [value],
      })),
    ],
    summary: `${bins.reduce((sum, bin) => sum + bin.count, 0)} ${countUnit} with readings across ${bins.length} value ranges.`,
  };
}
