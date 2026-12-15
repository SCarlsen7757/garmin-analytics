import * as echarts from "echarts/core";
import { type CustomSeriesOption } from "echarts/charts";
import { type Schema } from "@/lib/api";
import { dateLabel, shift } from "@/lib/dates";
import { countLabel, timeAxisLabelTemplate } from "@/lib/format";
import { beeswarmOffsets, spreadLabel, type Reading } from "@/lib/insight-data";
import type { ChartTable } from "@/components/chart-figure";
import {
  type Option,
  type PlotOption,
  type ThemeColor,
  sized,
  number,
  valueAxis,
  readingTable,
} from "@/components/insights/options";

type Box = Schema<"HrvBox">;
type Dot = { date: string; value: number };
type Lane = { label: string; title: string; nights: number; box: Box | null; dots: Dot[] };

const grid = { left: 52, right: 20, top: 28, bottom: 34 };
const ms = (value: number) => `${number(Math.round(value))} ms`;
const signedMs = (value: number) => `${value > 0 ? "+" : ""}${ms(value)}`;
const recorded = (readings: Reading[]): Dot[] =>
  readings.filter((p): p is Dot => p.value != null && Number.isFinite(p.value));

// Each lane is a box (median, middle half and Tukey whiskers, drawn when the backend sends one) with every reading
// as a dot packed beside it, so few or skewed readings stay visible instead of hiding behind a box.
function boxAndDots(
  lanes: Lane[],
  {
    height,
    color,
    yName,
    format,
    zeroLine = false,
  }: {
    height: number;
    color: ThemeColor;
    yName: string;
    format: (value: number) => string;
    zeroLine?: boolean;
  },
): PlotOption {
  const values = lanes.flatMap((lane) => [
    ...lane.dots.map((d) => d.value),
    ...(lane.box ? [lane.box.lowerWhisker, lane.box.upperWhisker] : []),
    ...(zeroLine ? [0] : []),
  ]);
  const low = Math.min(...values);
  const high = Math.max(...values);
  // Round the ends to a step the axis labels land on, since dots are packed against a fixed scale.
  const step = high - low > 40 ? 10 : 5;
  const [min, max] = [Math.floor((low - 1) / step) * step, Math.ceil((high + 1) / step) * step];
  return sized((theme, width): Option => {
    const stroke = theme[color];
    const renderBox: NonNullable<CustomSeriesOption["renderItem"]> = (_, api) => {
      const lane = Number(api.value(0));
      const [x, lower] = api.coord([lane, api.value(1)]);
      const [, q1] = api.coord([lane, api.value(2)]);
      const [, median] = api.coord([lane, api.value(3)]);
      const [, q3] = api.coord([lane, api.value(4)]);
      const [, upper] = api.coord([lane, api.value(5)]);
      const boxWidth = Math.min(44, (api.size!([1, 0]) as number[])[0] * 0.56);
      const style = { stroke, lineWidth: 1.5 };
      const line = (x1: number, y1: number, x2: number, y2: number, lineWidth = 1.5) => ({
        type: "line" as const,
        shape: { x1, y1, x2, y2 },
        style: { ...style, lineWidth },
      });
      return {
        type: "group",
        children: [
          line(x, lower, x, q1),
          line(x, q3, x, upper),
          line(x - boxWidth / 4, lower, x + boxWidth / 4, lower),
          line(x - boxWidth / 4, upper, x + boxWidth / 4, upper),
          {
            type: "rect",
            shape: { x: x - boxWidth / 2, y: q3, width: boxWidth, height: q1 - q3 },
            style: { ...style, fill: echarts.color.modifyAlpha(stroke, 0.14) },
          },
          line(x - boxWidth / 2, median, x + boxWidth / 2, median, 2.5),
        ],
      };
    };
    const plotWidth = Math.max(1, width - grid.left - grid.right);
    const plotHeight = Math.max(1, height - grid.top - grid.bottom);
    const laneWidth = plotWidth / Math.max(1, lanes.length);
    // Pack each lane's dots along the value axis, shrinking them until the widest lane fits.
    let diameter = 8;
    const pack = () =>
      lanes.map((lane) =>
        beeswarmOffsets(
          lane.dots.map((d) => d.value - min + 0.001),
          plotHeight,
          max - min + 0.001,
          diameter,
        ),
      );
    let offsets = pack();
    for (let i = 0; i < 8; i++) {
      const extent = Math.max(0, ...offsets.flat().map(Math.abs));
      if (extent + diameter / 2 <= laneWidth * 0.42 || diameter < 3) break;
      diameter *= 0.75;
      offsets = pack();
    }
    return {
      grid,
      // Lane i spans i to i + 1, so its label sits on the half tick at its centre.
      xAxis: {
        type: "value",
        min: 0,
        max: lanes.length,
        interval: 0.5,
        splitLine: { show: false },
        axisTick: { show: false },
        axisLine: { onZero: false, lineStyle: { color: theme.axis } },
        axisLabel: {
          color: theme.muted,
          fontSize: theme.fontSize(10),
          hideOverlap: true,
          formatter: (v: number) =>
            Number.isInteger(v) ? "" : (lanes[Math.floor(v)]?.label ?? ""),
        },
      },
      yAxis: {
        ...valueAxis(yName, theme),
        min,
        max,
        interval: step,
        axisLine: { show: false, onZero: false },
      },
      series: [
        {
          type: "custom",
          name: "Spread",
          z: 1,
          renderItem: renderBox,
          encode: { x: 0, y: [1, 2, 3, 4, 5] },
          data: lanes.flatMap((lane, i) =>
            lane.box
              ? [
                  [
                    i + 0.5,
                    lane.box.lowerWhisker,
                    lane.box.q1,
                    lane.box.median,
                    lane.box.q3,
                    lane.box.upperWhisker,
                  ],
                ]
              : [],
          ),
          tooltip: {
            formatter: (params: unknown) => {
              const { value } = params as { value: number[] };
              const lane = lanes[Math.floor(value[0])];
              return `${lane.title}\n${countLabel(lane.nights, "night")}\nMedian ${format(value[3])}\nMiddle half ${format(value[2])} to ${format(value[4])}`;
            },
          },
        },
        {
          type: "scatter",
          name: "Nights",
          z: 2,
          symbolSize: diameter * 0.85,
          itemStyle: { color: stroke, opacity: 0.7 },
          data: lanes.flatMap((lane, i) =>
            lane.dots.map((d, j) => [
              // A lane too crowded to pack overlaps its dots rather than spilling into the next lane.
              i + 0.5 + Math.max(-0.45, Math.min(0.45, (offsets[i][j] || 0) / laneWidth)),
              d.value,
              d.date,
            ]),
          ),
          tooltip: {
            formatter: (params: unknown) => {
              const { value } = params as { value: [number, number, string] };
              return `${dateLabel(value[2])}\n${format(value[1])}`;
            },
          },
          ...(zeroLine && {
            markLine: {
              silent: true,
              symbol: "none",
              label: { show: false },
              lineStyle: { color: theme.axis, type: "dashed" },
              data: [{ yAxis: 0 }],
            },
          }),
        },
      ],
    };
  });
}

function boxColumns(format: (value: number) => string): ChartTable["columns"] {
  return [
    { label: "Nights (nights)" },
    { label: "Median (ms)", format },
    { label: "Lower quartile (ms)", format },
    { label: "Upper quartile (ms)", format },
  ];
}

// Nightly HRV grouped by week or month: a period that moved shows as a shifted box, one bad night as a lone dot.
export function hrvSpread(
  hrv: Schema<"HrvInsights"> | undefined,
  readings: Reading[],
  from: string,
  height: number,
) {
  const nights = recorded(readings);
  const spread = hrv?.spread ?? [];
  const kind = hrv?.spreadBucket ?? null;
  const lanes: Lane[] = spread.map((bucket) => ({
    label: spreadLabel(bucket, kind),
    title: `${dateLabel(bucket.from)} – ${dateLabel(bucket.to)}`,
    nights: bucket.nights,
    box: bucket.box,
    dots: nights.filter((d) => d.date >= bucket.from && d.date <= bucket.to),
  }));
  // The spread starts at the first recorded night, so say so when that is later than the period.
  const start = spread[0] && spread[0].from > from ? ` · from ${dateLabel(spread[0].from)}` : "";
  return {
    option: boxAndDots(lanes, { height, color: "blue", yName: "ms", format: ms }),
    hasData: nights.length > 0,
    subtitle: `${countLabel(nights.length, "night")}${kind ? ` · grouped by ${kind}` : ""}${start}`,
    tables: [
      {
        name: "Spread",
        rowHeader: kind === "month" ? "Month" : kind === "week" ? "Week" : "Period",
        columns: boxColumns(number),
        rows: lanes.map((lane) => ({
          label: lane.title,
          values: [lane.nights, lane.box?.median, lane.box?.q1, lane.box?.q3],
        })),
      },
      readingTable(readings, [{ label: "Overnight HRV (ms)" }], ({ date, value }) => ({
        date,
        label: dateLabel(date),
        values: [value],
      })),
    ],
    summary: `Overnight HRV across ${countLabel(nights.length, "night")}${kind ? `, grouped by ${kind}` : ""}. Boxes show the median and middle half of each group with at least five nights; dots are single nights.`,
  };
}

// Each night against the median of the 28 days before it, after a day with a recorded run or without one.
export function hrvAfterRun(groups: Schema<"HrvRunGroup">[], height: number) {
  const names: Record<Schema<"HrvRunContext">, string> = {
    "after-run": "After a run",
    "no-run": "No run",
  };
  const order: Schema<"HrvRunContext">[] = ["after-run", "no-run"];
  const lanes: Lane[] = order.map((context) => {
    const group = groups.find((g) => g.context === context);
    return {
      label: names[context],
      title: `${names[context]} the day before`,
      nights: group?.nights ?? 0,
      box: group?.box ?? null,
      dots: (group?.points ?? []).map((p) => ({ date: p.date, value: p.deltaMs })),
    };
  });
  const [after, rest] = lanes;
  return {
    option: boxAndDots(lanes, {
      height,
      color: "blue",
      yName: "ms vs 28-day median",
      format: signedMs,
      zeroLine: true,
    }),
    hasData: lanes.some((lane) => lane.dots.length > 0),
    subtitle: `${after.nights} after a run · ${rest.nights} without · vs prior 28-day median`,
    tables: [
      {
        name: "Groups",
        rowHeader: "Day before",
        columns: boxColumns(signedMs),
        rows: lanes.map((lane) => ({
          label: lane.label,
          values: [lane.nights, lane.box?.median, lane.box?.q1, lane.box?.q3],
        })),
      },
      {
        name: "Nights",
        rowHeader: "Night",
        columns: [{ label: "Difference from prior 28-day median (ms)", format: signedMs }],
        rows: lanes.flatMap((lane) =>
          lane.dots.map((d) => ({
            date: d.date,
            label: `${dateLabel(d.date)} · ${lane.label}`,
            values: [d.value],
          })),
        ),
      },
    ],
    summary: `Overnight HRV minus the median of the 28 days before, on ${countLabel(after.nights, "night")} after a recorded run and ${countLabel(rest.nights, "night")} without one. This shows an association, not a cause; nights before the first imported run, or with fewer than 14 earlier readings, are left out.`,
  };
}

const statusNames: Record<NonNullable<Schema<"HrvStatusKind">>, string> = {
  balanced: "Balanced",
  unbalanced: "Unbalanced",
  low: "Low",
  poor: "Poor",
};

// Garmin's 7-day average against the balanced range Garmin judges it by. Each day carries its own range, so the
// ribbon follows the baseline as it drifts, and breaks where Garmin had none.
export function hrvBalance(hrv: Schema<"HrvInsights"> | undefined, from: string, to: string) {
  const status = hrv?.status ?? [];
  const rows = new Map(status.map((day) => [day.date, day]));
  // Start at Garmin's first status in the period, so history from before the watch measured HRV is not empty axis.
  const first = status[0]?.date;
  const start = first && first > from ? first : from;
  const dates: string[] = [];
  for (let date = start; date && date <= to; date = shift(date, 1)) dates.push(date);
  const day = (date: string) => rows.get(date);
  const ranged = (date: string) => {
    const d = day(date);
    return d?.balancedLowMs != null && d.balancedHighMs != null ? d : undefined;
  };
  const band = hrv?.band;
  const option: PlotOption = (theme) => ({
    grid: { left: 48, right: 20, top: 28, bottom: 34 },
    tooltip: {
      trigger: "axis",
      confine: true,
      formatter: (params: unknown) => {
        const [point] = params as { value: [string, number | null] }[];
        const d = point && day(point.value[0]);
        if (!d) return "";
        return [
          dateLabel(d.date),
          `Garmin 7-day HRV: ${d.weeklyAvgMs == null ? "No reading" : ms(d.weeklyAvgMs)}`,
          d.balancedLowMs != null && d.balancedHighMs != null
            ? `Balanced range: ${number(d.balancedLowMs)}–${ms(d.balancedHighMs)}`
            : "No baseline yet",
          ...(d.status ? [`Garmin status: ${statusNames[d.status]}`] : []),
        ].join("\n");
      },
    },
    xAxis: {
      type: "time",
      min: start,
      max: to,
      axisLine: { lineStyle: { color: theme.axis } },
      axisLabel: {
        color: theme.muted,
        fontSize: theme.fontSize(10),
        hideOverlap: true,
        formatter: timeAxisLabelTemplate(dates),
      },
      splitLine: { show: false },
    },
    yAxis: { ...valueAxis("ms", theme), scale: true },
    series: [
      {
        type: "line",
        name: "Range low",
        stack: "range",
        symbol: "none",
        silent: true,
        lineStyle: { opacity: 0 },
        data: dates.map((date) => [date, ranged(date)?.balancedLowMs ?? null]),
      },
      {
        type: "line",
        name: "Balanced range",
        stack: "range",
        symbol: "none",
        silent: true,
        lineStyle: { opacity: 0 },
        areaStyle: { color: echarts.color.modifyAlpha(theme.health, 0.18) },
        data: dates.map((date) => {
          const d = ranged(date);
          return [date, d ? d.balancedHighMs! - d.balancedLowMs! : null];
        }),
      },
      {
        type: "line",
        name: "Garmin 7-day HRV",
        symbol: "none",
        lineStyle: { color: theme.blue, width: 2 },
        itemStyle: { color: theme.blue },
        data: dates.map((date) => [date, day(date)?.weeklyAvgMs ?? null]),
      },
    ],
  });
  return {
    option,
    hasData: status.some((d) => d.weeklyAvgMs != null),
    subtitle: band?.eligible
      ? `Below range on ${band.below} of ${countLabel(band.eligible, "day")}`
      : "No Garmin baseline in this period",
    tables: [
      readingTable(
        status,
        [
          { label: "Garmin 7-day HRV (ms)", format: number },
          { label: "Balanced range low (ms)", format: number },
          { label: "Balanced range high (ms)", format: number },
        ],
        (d) => ({
          date: d.date,
          label: d.status ? `${dateLabel(d.date)} · ${statusNames[d.status]}` : dateLabel(d.date),
          values: [d.weeklyAvgMs, d.balancedLowMs, d.balancedHighMs],
        }),
      ),
    ],
    summary: band?.eligible
      ? `Garmin's 7-day HRV average, the one its HRV status uses, was below its balanced range on ${band.below}, within it on ${band.within} and above it on ${band.above} of ${countLabel(band.eligible, "day")} with a baseline. It can differ from the 7-day average in the HRV trend, which forms from as few as three nights.`
      : "Garmin had no HRV baseline in this period. It needs about three weeks of nightly readings to set one.",
  };
}
