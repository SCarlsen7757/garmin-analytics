"use client";
import { useMemo } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { api, unwrap } from "@/lib/api";
import { dateLabel } from "@/lib/dates";
import { chartTheme } from "@/lib/chart-theme";
import type { InsightSelection } from "@/lib/selection";
import {
  Option,
  Daily,
  number,
  valueAxis,
  readingPairs,
  daily,
  Panel,
} from "@/components/insights/plot";
import { scatter, histogram } from "@/components/insights/charts";
import {
  sleepTimeline,
  sleepSpread,
  stageRadar,
  stressSleepChart,
} from "@/features/daily/sleep-charts";
import { calorieRadar } from "@/features/daily/health-charts";

// Module level so the React Compiler does not mistake the `current` period for a ref.
export function currentReadings(data: Daily | undefined, id: string) {
  return data?.[id]?.current ?? [];
}
export function DailyInsights({
  page,
  selection,
}: {
  page: "sleep" | "health";
  selection: InsightSelection;
}) {
  const result = useQuery({
    queryKey: [
      "series",
      "daily-insights",
      page,
      selection.from,
      selection.to,
      selection.comparison,
    ],
    queryFn: async ({ signal }) => {
      const insights = await unwrap(
        api.GET("/api/insights/daily", { signal, params: { query: { ...selection, page } } }),
      );
      return { insights, data: daily(insights.readings) };
    },
    placeholderData: keepPreviousData,
    refetchInterval: 60000,
  });
  const charts = useMemo(() => {
    const theme = chartTheme();
    const data = result.data?.data ?? {};
    const insights = result.data?.insights;
    const groups = (id: string) => data[id] ?? { current: [], previous: [] };
    const values = groups(page === "sleep" ? "sleep" : "hrv");
    const dist = histogram(
      (page === "sleep" ? insights?.sleep : insights?.health)?.distribution ?? [],
      values,
      page === "sleep" ? "h" : "ms",
      page === "sleep" ? "hours" : "number",
      page === "sleep" ? "nights" : "days",
      page === "sleep" ? theme.sleep : theme.blue,
    );
    const count = values.current.filter((p) => p.value != null && Number.isFinite(p.value)).length;
    if (page === "sleep")
      return {
        first: sleepTimeline(data, {
          current: insights?.sleep?.windows ?? [],
          previous: insights?.sleep?.comparisonWindows ?? [],
        }),
        second: { ...dist, subtitle: `${count} nights` },
      };
    return { first: dist, second: dist };
  }, [page, result.data]);
  const health = useMemo(() => {
    const theme = chartTheme();
    const data = result.data?.data ?? {};
    const insights = result.data?.insights.health;
    const current = (id: string) => data[id]?.current ?? [];
    // Resting HR falls as HRV rises, so these two should slope down, and a point off the cloud flags an unusual day.
    const hrvHr = insights?.hrvRestingHr ?? [];
    // Garmin dates a night by the morning it ends, so same-date sleep feeds that day's Body Battery peak.
    const sleepBattery = insights?.sleepBattery ?? [];
    // Stress drains Body Battery through the day, and the recharge shows in the next day's peak.
    const stressBattery = insights?.stressNextDayBattery ?? [];
    const steps = insights?.steps ?? [];
    const stressChart = scatter(
      { current: stressBattery, previous: [] },
      "Average stress",
      "Next-day Body Battery peak",
      theme.warn,
      {
        headers: ["Average stress (score)", "Next-day Body Battery peak (score)"],
        readings: {
          current: readingPairs(current("stress"), current("bodyBattery"), true),
          previous: [],
        },
      },
    );
    const stressTooltip = {
      confine: true,
      formatter: (params: unknown) => {
        const { value } = params as { value: [number, number, string] };
        const pair = stressBattery.find((p) => p.date === value[2]);
        return pair
          ? `Stress day: ${dateLabel(pair.date)}\nAverage stress: ${number(pair.x)}\nBody Battery peak ${dateLabel(pair.nextDate)}: ${number(pair.y)}`
          : "";
      },
    };
    stressChart.option.tooltip = stressTooltip;
    (stressChart.option.series as { tooltip?: unknown }[]).forEach(
      (s) => (s.tooltip = stressTooltip),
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
        ...scatter(
          { current: hrvHr, previous: [] },
          "Overnight HRV (ms)",
          "Resting HR (bpm)",
          theme.blue,
          {
            readings: { current: readingPairs(current("hrv"), current("restingHr")), previous: [] },
          },
        ),
        subtitle: `${hrvHr.length} paired days`,
      },
      sleepBattery: {
        ...scatter(
          { current: sleepBattery, previous: [] },
          "Sleep (h)",
          "Body Battery peak",
          theme.sleep,
          {
            headers: ["Sleep (h)", "Body Battery peak (score)"],
            readings: {
              current: readingPairs(current("sleep"), current("bodyBattery")),
              previous: [],
            },
          },
        ),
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
  const radar = useMemo(
    () =>
      stageRadar(result.data?.insights.sleep?.composition ?? { count: 0, hours: [], shares: [] }),
    [result.data],
  );
  const calories = useMemo(
    () =>
      calorieRadar(result.data?.insights.health?.calories ?? { count: 0, kcal: [], shares: [] }),
    [result.data],
  );
  const spread = useMemo(
    () => sleepSpread(currentReadings(result.data?.data, "sleep")),
    [result.data],
  );
  const stressSleep = useMemo(
    () =>
      stressSleepChart(
        result.data?.data ?? {},
        result.data?.insights.sleep?.stressBeforeSleep ?? [],
      ),
    [result.data],
  );
  if (page === "sleep")
    return (
      <>
        <Panel title="Sleep windows" height={400} result={result} {...charts.first} />
        <Panel title="Sleep duration by weekday" height={400} result={result} {...spread} />
        <Panel title="Sleep stage composition" result={result} {...radar} />
        <Panel title="Daytime stress vs following sleep" result={result} {...stressSleep} />
        <div className="panel-wide">
          <Panel title="Sleep duration distribution" result={result} {...charts.second} />
        </div>
      </>
    );
  return (
    <>
      <Panel title="HRV vs resting heart rate" height={280} result={result} {...health.hrvHr} />
      <Panel
        title="Sleep vs Body Battery peak"
        height={280}
        result={result}
        {...health.sleepBattery}
      />
      <Panel
        title="Stress vs next-day Body Battery"
        height={280}
        result={result}
        {...health.stressBattery}
      />
      <Panel title="Where calories are burned" height={280} result={result} {...calories} />
      <div className="panel-wide">
        <Panel title="Steps by weekday" height={280} result={result} {...health.steps} />
      </div>
    </>
  );
}
