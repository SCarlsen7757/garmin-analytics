"use client";
import { type Schema } from "@/lib/api";
import { chartTheme } from "@/lib/chart-theme";
import { PlotOption, number } from "@/components/insights/plot";

export function calorieRadar(split: Schema<"CalorieSplit">) {
  const theme = chartTheme();
  const labels = ["Sleep", "Daily living", "Activities"];
  const color = theme.health;
  const peak = Math.min(100, Math.ceil((Math.max(...split.shares) + 5) / 10) * 10);
  // ECharts lays axes counter-clockwise, so keep the labels in reading order clockwise.
  const order = [0, 2, 1];
  const option: PlotOption = (width) => ({
    radar: {
      center: ["50%", "52%"],
      radius: Math.min(100, (width - 100) / 2),
      startAngle: 90,
      splitNumber: 4,
      indicator: order.map((i) => ({ name: labels[i], min: 0, max: peak })),
      axisName: { color: theme.muted, fontSize: theme.fontSize(11) },
      axisNameGap: 10,
      axisLine: { lineStyle: { color: theme.axis } },
      splitLine: { lineStyle: { color: theme.grid } },
      splitArea: { show: false },
      axisLabel: { show: false },
    },
    tooltip: {
      confine: true,
      formatter: () =>
        labels
          .map(
            (label, i) =>
              `${label}: ${number(Math.round(split.kcal[i]))} kcal · ${split.shares[i].toFixed(1)}%`,
          )
          .join("\n"),
    },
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
  });
  return {
    option,
    hasData: split.count > 0,
    subtitle: `Average of ${split.count} days · ${number(Math.round(split.kcal.reduce((a, b) => a + b, 0)))} kcal/day`,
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
    summary: `Average energy use across ${split.count} days, divided into sleep, daily living and activities.`,
  };
}
