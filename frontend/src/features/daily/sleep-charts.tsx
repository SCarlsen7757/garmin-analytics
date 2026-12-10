"use client";
import * as echarts from "echarts/core";
import { type CustomSeriesOption } from "echarts/charts";
import { type Schema } from "@/lib/api";
import { dateLabel } from "@/lib/dates";
import { displayLabel, shortWeekdays } from "@/lib/format";
import { beeswarmOffsets, type Reading } from "@/lib/insight-data";
import { chartTheme } from "@/lib/chart-theme";
import {
  Option,
  PlotOption,
  Groups,
  Daily,
  number,
  clock,
  valueAxis,
  periodTables,
  readingPairs,
  periodLegend,
} from "@/components/insights/plot";
import { scatter } from "@/components/insights/charts";

export function sleepTimeline(data: Daily, windows: Groups<Schema<"SleepSpan">>) {
  const theme = chartTheme();
  const bed = data.bedtime ?? { current: [], previous: [] };
  const wake = data.wakeTime ?? { current: [], previous: [] };
  const groups = [windows.current, windows.previous];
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
export function sleepSpread(readings: Reading[]) {
  const theme = chartTheme();
  const days = shortWeekdays;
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
export function stageRadar(composition: Schema<"SleepComposition">) {
  const theme = chartTheme();
  const labels = ["Light", "Deep", "REM", "Awake"];
  // ECharts lays axes counter-clockwise, so keep stage order clockwise.
  const order = [0, 3, 2, 1];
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
        labels
          .map(
            (label, i) =>
              `${label}: ${composition.shares[i].toFixed(1)}% · ${displayLabel(composition.hours[i], "hours")}`,
          )
          .join("\n"),
    },
    series: [
      {
        type: "radar",
        name: "Sleep window",
        symbol: "circle",
        symbolSize: 4,
        lineStyle: { color: theme.sleep, width: 2, type: "solid" },
        itemStyle: { color: theme.sleep },
        areaStyle: { color: theme.sleep, opacity: 0.12 },
        data: [{ name: "Sleep window", value: order.map((index) => composition.shares[index]) }],
      },
    ],
  });
  return {
    option,
    hasData: composition.count > 0,
    subtitle: `${composition.count} nights`,
    tables: [
      {
        rowHeader: "Stage",
        columns: [{ label: "Average duration (h)" }, { label: "Share of sleep window (%)" }],
        rows: labels.map((label, i) => ({
          label,
          values: composition.count ? [composition.hours[i], composition.shares[i]] : [],
        })),
      },
    ],
    summary: `Average shares of light, deep, REM and awake time across ${composition.count} nights with all stages recorded.`,
  };
}
// Module level so the React Compiler does not mistake the `current` period for a ref.
export function stressSleepChart(data: Daily, pairs: Schema<"NextDayPair">[]) {
  const theme = chartTheme();
  const stress = data.stress?.current ?? [];
  const awake = data.awake?.current ?? [];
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
        ? `Stress day: ${dateLabel(pair.date)}\nAverage stress: ${number(pair.x)}\nGarmin sleep date: ${dateLabel(pair.nextDate)}\nAwake: ${number(pair.y)} minutes`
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
