import * as echarts from "echarts/core";
import { type CustomSeriesOption } from "echarts/charts";
import { type Schema } from "@/lib/api";
import { dateLabel, isValidDate, mondayIndex } from "@/lib/dates";
import { countLabel, displayLabel, percentageLabel, shortWeekdays } from "@/lib/format";
import { beeswarmOffsets, type Reading } from "@/lib/insight-data";
import {
  type PlotOption,
  type Daily,
  sized,
  number,
  clock,
  valueAxis,
  readingTable,
  readingPairs,
  clockwise,
  radarSetup,
} from "@/components/insights/options";
import { scatter } from "@/components/insights/charts";

export function sleepTimeline(data: Daily, windows: Schema<"SleepSpan">[]) {
  const bed = data.bedtime ?? [];
  const wake = data.wakeTime ?? [];
  // Place each night on the row of its date in the API's daily buckets.
  const index = new Map(bed.map((p, i) => [p.date, i]));
  const maxTime = Math.max(36, ...windows.map((p) => p.end));
  const option: PlotOption = (theme) => {
    const render: NonNullable<CustomSeriesOption["renderItem"]> = (params, api) => {
      const row = Number(api.value(2));
      const left = api.coord([api.value(0), row]);
      const right = api.coord([api.value(1), row]);
      const size = api.size!([0, 1]) as number[];
      const height = Math.min(16, size[1] * 0.65);
      const bounds = params.coordSys as unknown as {
        x: number;
        y: number;
        width: number;
        height: number;
      };
      const shape = echarts.graphic.clipRectByRect(
        { x: left[0], y: left[1] - height / 2, width: right[0] - left[0], height },
        bounds,
      );
      return shape ? { type: "rect", shape, style: { fill: theme.sleep, opacity: 0.9 } } : null;
    };
    return {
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
        data: bed.map((p) => p.date),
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
          startValue: Math.max(0, bed.length - 28),
          endValue: Math.max(0, bed.length - 1),
          borderColor: "transparent",
          fillerColor: echarts.color.modifyAlpha(theme.sleep, 0x30 / 255),
          handleStyle: { color: theme.sleep },
        },
        {
          type: "inside",
          yAxisIndex: 0,
          filterMode: "weakFilter",
          startValue: Math.max(0, bed.length - 28),
          endValue: Math.max(0, bed.length - 1),
        },
      ],
      series: [
        {
          type: "custom",
          itemStyle: { color: theme.sleep },
          renderItem: render,
          encode: { x: [0, 1], y: 2 },
          data: windows.map((p) => [p.start, p.end, index.get(p.date), p.date]),
          tooltip: {
            formatter: (params: unknown) => {
              const { value } = params as { value: [number, number, number, string] };
              return `${dateLabel(value[3])}\n${clock(value[0])} – ${clock(value[1])}`;
            },
          },
        },
      ],
    };
  };
  return {
    option,
    hasData: windows.length > 0,
    subtitle: countLabel(windows.length, "night"),
    tables: [
      readingTable(
        readingPairs(bed, wake),
        [
          {
            label: "Bedtime (local time)",
            format: (value) => displayLabel(value, "clock-time-from-noon"),
          },
          { label: "Wake time (local time)", format: clock },
        ],
        ({ date, x, y }) => ({ date, label: dateLabel(date), values: [x, y] }),
      ),
    ],
    summary: `${countLabel(windows.length, "night")} with a bedtime and wake time. Dates are the mornings attributed by Garmin.`,
  };
}
export function sleepSpread(readings: Reading[]) {
  const days = shortWeekdays;
  const nights = readings.filter(
    (p): p is Reading & { value: number } =>
      p.value != null && Number.isFinite(p.value) && p.value > 0 && isValidDate(p.date),
  );
  const groups = days.map((_, weekday) => nights.filter((p) => mondayIndex(p.date) === weekday));
  const maximum = Math.max(10, Math.ceil(Math.max(0, ...nights.map((p) => p.value))));
  const option = sized((theme, width) => {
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
  });
  return {
    option,
    hasData: nights.length > 0,
    subtitle: countLabel(nights.length, "night"),
    tables: [
      readingTable(readings, [{ label: "Sleep duration (h)" }], ({ date, value }) => ({
        date,
        label: dateLabel(date),
        values: [value],
      })),
    ],
    summary: `${countLabel(nights.length, "night")} of recorded sleep duration grouped by weekday.`,
  };
}
export function stageRadar(composition: Schema<"SleepComposition">) {
  const labels = ["Light", "Deep", "REM", "Awake"];
  const order = clockwise([0, 1, 2, 3]);
  const tooltip = () =>
    labels.map(
      (label, i) =>
        `${label}: ${percentageLabel(composition.shares[i])} · ${displayLabel(composition.hours[i], "hours")}`,
    );
  const option = sized((theme, width) => ({
    ...radarSetup(theme, width, {
      indicator: order.map((i) => ({ name: labels[i], min: 0, max: 100 })),
      tooltip,
      centerY: "46%",
      maxRadius: 108,
      padding: 100,
      legend: true,
    }),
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
  }));
  return {
    option,
    hasData: composition.count > 0,
    subtitle: countLabel(composition.count, "night"),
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
    summary: `Average shares of light, deep, REM and awake time across ${countLabel(composition.count, "night")} with all stages recorded.`,
  };
}
export function stressSleepChart(data: Daily, pairs: Schema<"NextDayPair">[]) {
  const stress = data.stress ?? [];
  const awake = data.awake ?? [];
  const chart = scatter(pairs, "Daytime stress", "Awake (minutes)", "warn", {
    headers: ["Daytime stress (score)", "Awake the following night (minutes)"],
    readings: readingPairs(stress, awake, true).map(({ y, ...point }) => ({
      ...point,
      y: y == null ? y : y * 60,
    })),
    // Each point pairs two dates, so the tooltip names both.
    describe: (date) => {
      const pair = pairs.find((p) => p.date === date);
      return pair
        ? `Stress day: ${dateLabel(pair.date)}\nAverage stress: ${number(pair.x)}\nGarmin sleep date: ${dateLabel(pair.nextDate)}\nAwake: ${number(pair.y)} minutes`
        : "";
    },
  });
  return {
    ...chart,
    subtitle: countLabel(pairs.length, "paired night"),
  };
}
