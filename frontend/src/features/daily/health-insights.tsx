"use client";
import { useMemo } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { queries } from "@/lib/queries";
import { dateLabel } from "@/lib/dates";
import { chartTheme } from "@/lib/chart-theme";
import type { InsightSelection } from "@/lib/selection";
import { Option, number, valueAxis, readingPairs, Panel } from "@/components/insights/plot";
import { scatter } from "@/components/insights/charts";
import { calorieRadar } from "@/features/daily/health-charts";
import { healthLayout as layout } from "@/features/daily/insight-layout";

export function HealthInsights({ selection }: { selection: InsightSelection }) {
  const result = useQuery({
    ...queries.dailyInsights({ from: selection.from, to: selection.to, page: "health" }),
    placeholderData: keepPreviousData,
  });
  const charts = useMemo(() => {
    const theme = chartTheme();
    const data = result.data?.readings ?? {};
    const insights = result.data?.health;
    const readings = (id: string) => data[id] ?? [];
    // Resting HR falls as HRV rises, so these two should slope down, and a point off the cloud flags an unusual day.
    const hrvHr = insights?.hrvRestingHr ?? [];
    // Garmin dates a night by the morning it ends, so same-date sleep feeds that day's Body Battery peak.
    const sleepBattery = insights?.sleepBattery ?? [];
    // Stress drains Body Battery through the day, and the recharge shows in the next day's peak.
    const stressBattery = insights?.stressNextDayBattery ?? [];
    const steps = insights?.steps ?? [];
    const stressChart = scatter(
      stressBattery,
      "Average stress",
      "Next-day Body Battery peak",
      theme.warn,
      {
        headers: ["Average stress (score)", "Next-day Body Battery peak (score)"],
        readings: readingPairs(readings("stress"), readings("bodyBattery"), true),
        // Each point pairs two dates, so the tooltip names both.
        describe: (date) => {
          const pair = stressBattery.find((p) => p.date === date);
          return pair
            ? `Stress day: ${dateLabel(pair.date)}\nAverage stress: ${number(pair.x)}\nBody Battery peak ${dateLabel(pair.nextDate)}: ${number(pair.y)}`
            : "";
        },
      },
    );
    const stepsOption: Option = {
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
              return `${day.name}: ${day.mean == null ? "No reading" : `${number(Math.round(day.mean))} steps/day on average`}\n${day.count} days`;
            },
          },
        },
      ],
    };
    return {
      hrvHr: {
        ...scatter(hrvHr, "Overnight HRV (ms)", "Resting HR (bpm)", theme.blue, {
          readings: readingPairs(readings("hrv"), readings("restingHr")),
        }),
        subtitle: `${hrvHr.length} paired days`,
      },
      sleepBattery: {
        ...scatter(sleepBattery, "Sleep (h)", "Body Battery peak", theme.sleep, {
          headers: ["Sleep (h)", "Body Battery peak (score)"],
          readings: readingPairs(readings("sleep"), readings("bodyBattery")),
        }),
        subtitle: `${sleepBattery.length} paired days`,
      },
      stressBattery: {
        ...stressChart,
        subtitle: `${stressBattery.length} paired days`,
      },
      steps: {
        option: stepsOption,
        hasData: steps.some((day) => day.count > 0),
        subtitle: `${steps.reduce((sum, day) => sum + day.count, 0)} days`,
        tables: [
          {
            rowHeader: "Weekday",
            columns: [{ label: "Average steps (steps/day)" }, { label: "Recorded days (days)" }],
            rows: steps.map((day) => ({ label: day.name, values: [day.mean, day.count] })),
          },
        ],
        summary: `Average recorded steps by weekday across ${steps.reduce((sum, day) => sum + day.count, 0)} days.`,
      },
    };
  }, [result.data]);
  const calories = useMemo(
    () => calorieRadar(result.data?.health?.calories ?? { count: 0, kcal: [], shares: [] }),
    [result.data],
  );
  return (
    <>
      <Panel
        title="HRV vs resting heart rate"
        {...layout.hrvHr}
        result={result}
        {...charts.hrvHr}
      />
      <Panel
        title="Sleep vs Body Battery peak"
        {...layout.sleepBattery}
        result={result}
        {...charts.sleepBattery}
      />
      <Panel
        title="Stress vs next-day Body Battery"
        {...layout.stressBattery}
        result={result}
        {...charts.stressBattery}
      />
      <Panel title="Where calories are burned" {...layout.calories} result={result} {...calories} />
      <div className="panel-wide">
        <Panel title="Steps by weekday" result={result} {...charts.steps} />
      </div>
    </>
  );
}
