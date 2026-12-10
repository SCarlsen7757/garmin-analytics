"use client";
import { type Schema } from "@/lib/api";
import type { DisplayKind } from "@/lib/api";
import { dateLabel } from "@/lib/dates";
import { displayLabel } from "@/lib/format";
import { type Reading, type Pair } from "@/lib/insight-data";
import { chartTheme } from "@/lib/chart-theme";
import {
  Option,
  Groups,
  number,
  valueAxis,
  periodTables,
  periodLegend,
} from "@/components/insights/plot";

export function scatter(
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
// The backend bins both periods with the same edges; groups supply the per-reading tables.
export function histogram(
  bins: Schema<"DistributionBin">[],
  groups: Groups<Reading>,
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
        data: bins.map((b) => b[key as "current" | "comparison"]),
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
        rows: bins.map((bin) => ({ label: range(bin), values: [bin.current, bin.comparison] })),
      },
      ...periodTables(groups, [{ label: `Reading (${unit})`, format }], ({ date, value }) => ({
        date,
        label: dateLabel(date),
        values: [value],
      })),
    ],
    summary: `${bins.reduce((sum, bin) => sum + bin.current + bin.comparison, 0)} ${countUnit} with readings across ${bins.length} value ranges.`,
  };
}
