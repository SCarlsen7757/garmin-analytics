"use client";
import * as echarts from "echarts/core";
import { type Schema } from "@/lib/api";
import { dateLabel } from "@/lib/dates";
import { displayLabel } from "@/lib/format";
import { beeswarmOffsets } from "@/lib/insight-data";
import { chartTheme } from "@/lib/chart-theme";
import {
  Option,
  PlotOption,
  Groups,
  number,
  valueAxis,
  periodTables,
  periodLegend,
} from "@/components/insights/plot";

export type RunPoint = Schema<"RunPoint">;
export function lengthSpread(data: Groups<RunPoint>) {
  const theme = chartTheme();
  const groups = [data.current, data.previous].map((runs) =>
    runs.filter((r): r is RunPoint & { distanceKm: number } => r.distanceKm != null),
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
      values: [run.distanceKm],
    })),
    summary: `Distance of ${groups[0].length} current runs${compare ? ` and ${groups[1].length} comparison runs` : ""}.`,
  };
}
export function rhythmChart(recorded: Schema<"WeekdayShare">[]) {
  const theme = chartTheme();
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
export function startTimeChart(windows: Schema<"StartWindow">[], timeZone: string) {
  const theme = chartTheme();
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
export type RunningView = "all" | "run-lengths" | "pace" | "individual" | "patterns";
