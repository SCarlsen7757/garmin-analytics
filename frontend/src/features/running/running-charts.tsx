import * as echarts from "echarts/core";
import { type Schema } from "@/lib/api";
import { dateLabel } from "@/lib/dates";
import { countLabel, displayLabel, percentageLabel } from "@/lib/format";
import { beeswarmOffsets } from "@/lib/insight-data";
import {
  sized,
  number,
  valueAxis,
  readingTable,
  clockwise,
  radarSetup,
} from "@/components/insights/options";

export type RunPoint = Schema<"RunPoint">;
export function lengthSpread(runs: RunPoint[]) {
  const measured = runs.filter((r): r is RunPoint & { distanceKm: number } => r.distanceKm != null);
  const maxDistance = Math.max(
    2,
    Math.ceil(Math.max(0, ...measured.map((r) => r.distanceKm)) / 2) * 2,
  );
  const option = sized((theme, width) => {
    const laneHeight = 195;
    const pack = (diameter: number) =>
      beeswarmOffsets(
        measured.map((r) => r.distanceKm),
        width - 72,
        maxDistance,
        diameter,
      );
    let diameter = 10;
    let offsets = pack(diameter);
    const extent = Math.max(0, ...offsets.map(Math.abs));
    if (extent > laneHeight / 2 - diameter) {
      diameter *= (laneHeight / 2 - diameter) / extent;
      offsets = pack(diameter);
    }
    return {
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
      yAxis: { type: "value", min: 0, max: 1, inverse: true, show: false },
      series: [
        {
          type: "scatter",
          symbolSize: diameter * 0.85,
          itemStyle: { color: theme.primary, opacity: 0.9 },
          data: measured.map((r, i) => [
            r.distanceKm,
            0.5 + offsets[i] / laneHeight,
            r.date,
            r.name,
          ]),
          markLine: {
            silent: true,
            symbol: "none",
            label: { show: false },
            lineStyle: { color: theme.grid, type: "solid", width: 1 },
            data: [{ yAxis: 0.5 }],
          },
          tooltip: {
            formatter: (params: unknown) => {
              const { value } = params as { value: [number, number, string, string] };
              return value[3] + "\n" + dateLabel(value[2]) + "\n" + number(value[0]) + " km";
            },
          },
        },
      ],
    };
  });
  return {
    option,
    hasData: measured.length > 0,
    tables: [
      readingTable(runs, [{ label: "Distance (km)" }], (run) => ({
        date: run.date,
        label: `${dateLabel(run.date)} · ${run.name}`,
        values: [run.distanceKm],
      })),
    ],
    summary: `Distance of ${countLabel(measured.length, "run")}.`,
  };
}
// A radar area that fades from the given opacity at the top to a faint one at the bottom.
const fadingArea = (color: string, top: number) =>
  new echarts.graphic.LinearGradient(0, 0, 0, 1, [
    { offset: 0, color: echarts.color.modifyAlpha(color, top / 255) },
    { offset: 1, color: echarts.color.modifyAlpha(color, 0x15 / 255) },
  ]);
export function rhythmChart(recorded: Schema<"WeekdayShare">[]) {
  const totalRuns = recorded.reduce((sum, day) => sum + day.runs, 0);
  if (!totalRuns) return { option: () => ({}), hasData: false, subtitle: "0 runs" };
  const frequency = (count: number) => (count / totalRuns) * 100;
  // Both radars use the same observations and outer scale for a fair visual comparison.
  const outer = Math.max(
    20,
    Math.ceil(Math.max(...recorded.flatMap((day) => [day.share, frequency(day.runs)])) / 10) * 10,
  );
  const days = recorded;
  // Calendar order clockwise from Monday.
  const ordered = clockwise(days);
  const names = ["Running time", "Run count"];
  const option = sized((theme, width) => ({
    ...radarSetup(theme, width, {
      indicator: ordered.map((day) => ({ name: day.name.slice(0, 3), min: 0, max: outer })),
      tooltip: () =>
        days.map(
          (day) =>
            `${day.name}: time ${percentageLabel(day.share)}, runs ${percentageLabel(frequency(day.runs))}\n${displayLabel(day.seconds / 3600, "hours")} · ${countLabel(day.runs, "run")}`,
        ),
      centerY: "47%",
      maxRadius: 110,
      padding: 60,
      legend: names,
      axisNameGap: 9,
      lineHeight: 16,
    }),
    series: names.map((name, index) => {
      const color = index ? theme.blue : theme.primary;
      return {
        type: "radar",
        name,
        symbol: "none",
        lineStyle: { color, width: 2, type: index ? "dashed" : "solid" },
        itemStyle: { color },
        areaStyle: { color: fadingArea(color, 0x45) },
        data: [{ name, value: ordered.map((day) => (index ? frequency(day.runs) : day.share)) }],
      };
    }),
  }));
  return {
    option,
    hasData: true,
    subtitle: countLabel(totalRuns, "run"),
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
    summary: `${countLabel(totalRuns, "run")} by weekday, comparing the shares of running time and run count.`,
  };
}
export function startTimeChart(windows: Schema<"StartWindow">[], timeZone: string) {
  const count = windows.reduce((sum, window) => sum + window.count, 0);
  if (!count) return { option: () => ({}), hasData: false, subtitle: "0 runs" };
  const outer = Math.max(
    20,
    Math.ceil(Math.max(...windows.map((window) => window.share)) / 10) * 10,
  );
  const ordered = clockwise(windows);
  const option = sized((theme, width) => ({
    ...radarSetup(theme, width, {
      indicator: ordered.map((window) => ({ name: window.name, min: 0, max: outer })),
      tooltip: () =>
        windows.map(
          (window) =>
            `${window.name}: ${countLabel(window.count, "run")} · ${percentageLabel(window.share)}`,
        ),
      centerY: "50%",
      maxRadius: 116,
      padding: 80,
      axisNameGap: 9,
      lineHeight: 16,
    }),
    series: [
      {
        type: "radar",
        name: "Run starts",
        symbol: "none",
        lineStyle: { color: theme.warn, width: 2 },
        areaStyle: { color: fadingArea(theme.warn, 0x65) },
        data: [{ name: "Run starts", value: ordered.map((window) => window.share) }],
      },
    ],
  }));
  return {
    option,
    hasData: true,
    subtitle: countLabel(count, "run"),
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
    summary: `${countLabel(count, "run")} grouped into four-hour start windows in ${timeZone}.`,
  };
}
// The Running page shows the per-run charts and the weekly patterns in separate groups.
export type RunningView = "individual" | "patterns";
