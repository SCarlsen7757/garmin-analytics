"use client";
import { useMemo } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { queries } from "@/lib/queries";
import { dateLabel } from "@/lib/dates";
import { countLabel } from "@/lib/format";
import type { InsightSelection } from "@/lib/selection";
import { Panel } from "@/components/insights/plot";
import { number, readingPairs } from "@/components/insights/options";
import { scatter } from "@/components/insights/charts";
import { calorieRadar, stepsByWeekday } from "@/features/daily/health-charts";
import { hrvAfterRun, hrvBalance, hrvSpread } from "@/features/daily/hrv-charts";
import { healthLayout as layout } from "@/features/daily/insight-layout";

export function HealthInsights({ selection }: { selection: InsightSelection }) {
  const result = useQuery({
    ...queries.healthInsights({ from: selection.from, to: selection.to }),
    placeholderData: keepPreviousData,
  });
  const charts = useMemo(() => {
    const data = result.data?.readings ?? {};
    const insights = result.data;
    const readings = (id: string) => data[id] ?? [];
    // Resting HR falls as HRV rises, so these two should slope down, and a point off the cloud flags an unusual day.
    const hrvHr = insights?.hrvRestingHr ?? [];
    // Garmin dates a night by the morning it ends, so same-date sleep feeds that day's Body Battery peak.
    const sleepBattery = insights?.sleepBattery ?? [];
    // Stress drains Body Battery through the day, and the recharge shows in the next day's peak.
    const stressBattery = insights?.stressNextDayBattery ?? [];
    const stressChart = scatter(
      stressBattery,
      "Average stress",
      "Next-day Body Battery peak",
      "warn",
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
    return {
      hrvHr: {
        ...scatter(hrvHr, "Overnight HRV (ms)", "Resting HR (bpm)", "blue", {
          readings: readingPairs(readings("hrv"), readings("restingHr")),
        }),
        subtitle: countLabel(hrvHr.length, "paired day"),
      },
      sleepBattery: {
        ...scatter(sleepBattery, "Sleep (h)", "Body Battery peak", "sleep", {
          headers: ["Sleep (h)", "Body Battery peak (score)"],
          readings: readingPairs(readings("sleep"), readings("bodyBattery")),
        }),
        subtitle: countLabel(sleepBattery.length, "paired day"),
      },
      stressBattery: {
        ...stressChart,
        subtitle: countLabel(stressBattery.length, "paired day"),
      },
      steps: stepsByWeekday(insights?.steps ?? []),
    };
  }, [result.data]);
  const calories = useMemo(
    () => calorieRadar(result.data?.calories ?? { count: 0, kcal: [], shares: [] }),
    [result.data],
  );
  const hrv = useMemo(() => {
    const insights = result.data?.hrv;
    return {
      spread: hrvSpread(
        insights,
        result.data?.readings.hrv ?? [],
        selection.from,
        layout.hrvSpread.height,
      ),
      balance: hrvBalance(insights, selection.from, selection.to),
      afterRun: hrvAfterRun(insights?.afterRun ?? [], 280),
    };
  }, [result.data, selection.from, selection.to]);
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
      <div className="panel-wide">
        <Panel
          title="HRV spread over time"
          height={layout.hrvSpread.height}
          result={result}
          {...hrv.spread}
        />
      </div>
      <Panel
        title="Garmin 7-day HRV vs balanced range"
        {...layout.hrvBalance}
        result={result}
        {...hrv.balance}
      />
      <Panel title="HRV after a run" {...layout.hrvAfterRun} result={result} {...hrv.afterRun} />
    </>
  );
}
