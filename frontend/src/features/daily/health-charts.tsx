import { type Schema } from "@/lib/api";
import { countLabel, percentageLabel } from "@/lib/format";
import {
  type PlotOption,
  sized,
  number,
  valueAxis,
  clockwise,
  radarSetup,
} from "@/components/insights/options";

export function calorieRadar(split: Schema<"CalorieSplit">) {
  const labels = ["Sleep", "Daily living", "Activities"];
  const peak = Math.min(100, Math.ceil((Math.max(...split.shares) + 5) / 10) * 10);
  const order = clockwise([0, 1, 2]);
  const option = sized((theme, width) => {
    const color = theme.health;
    return {
      ...radarSetup(theme, width, {
        indicator: order.map((i) => ({ name: labels[i], min: 0, max: peak })),
        tooltip: () =>
          labels.map(
            (label, i) =>
              `${label}: ${number(Math.round(split.kcal[i]))} kcal · ${percentageLabel(split.shares[i])}`,
          ),
        centerY: "52%",
        maxRadius: 100,
        padding: 100,
        axisLabels: false,
      }),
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
    };
  });
  return {
    option,
    hasData: split.count > 0,
    subtitle: `Average of ${countLabel(split.count, "day")} · ${number(Math.round(split.kcal.reduce((a, b) => a + b, 0)))} kcal/day`,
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
    summary: `Average energy use across ${countLabel(split.count, "day")}, divided into sleep, daily living and activities.`,
  };
}
export function stepsByWeekday(steps: Schema<"WeekdayAverage">[]) {
  const days = steps.reduce((sum, day) => sum + day.count, 0);
  const option: PlotOption = (theme) => ({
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
            return `${day.name}: ${day.mean == null ? "No reading" : `${number(Math.round(day.mean))} steps/day on average`}\n${countLabel(day.count, "day")}`;
          },
        },
      },
    ],
  });
  return {
    option,
    hasData: steps.some((day) => day.count > 0),
    subtitle: countLabel(days, "day"),
    tables: [
      {
        rowHeader: "Weekday",
        columns: [{ label: "Average steps (steps/day)" }, { label: "Recorded days (days)" }],
        rows: steps.map((day) => ({ label: day.name, values: [day.mean, day.count] })),
      },
    ],
    summary: `Average recorded steps by weekday across ${countLabel(days, "day")}.`,
  };
}
