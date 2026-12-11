"use client";
import { useMemo } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { queries } from "@/lib/queries";
import { chartTheme } from "@/lib/chart-theme";
import type { InsightSelection } from "@/lib/selection";
import { Panel } from "@/components/insights/plot";
import { histogram } from "@/components/insights/charts";
import {
  sleepTimeline,
  sleepSpread,
  stageRadar,
  stressSleepChart,
} from "@/features/daily/sleep-charts";
import { sleepLayout as layout } from "@/features/daily/insight-layout";

export function SleepInsights({ selection }: { selection: InsightSelection }) {
  const result = useQuery({
    ...queries.dailyInsights({ from: selection.from, to: selection.to, page: "sleep" }),
    placeholderData: keepPreviousData,
  });
  const charts = useMemo(() => {
    const theme = chartTheme();
    const data = result.data?.readings ?? {};
    const sleep = result.data?.sleep;
    const nights = data.sleep ?? [];
    const count = nights.filter((p) => p.value != null && Number.isFinite(p.value)).length;
    return {
      windows: sleepTimeline(data, sleep?.windows ?? []),
      weekdays: sleepSpread(nights),
      stages: stageRadar(sleep?.composition ?? { count: 0, hours: [], shares: [] }),
      stressSleep: stressSleepChart(data, sleep?.stressBeforeSleep ?? []),
      distribution: {
        ...histogram(sleep?.distribution ?? [], nights, "h", "hours", "nights", theme.sleep),
        subtitle: `${count} nights`,
      },
    };
  }, [result.data]);
  return (
    <>
      <Panel title="Sleep windows" {...layout.windows} result={result} {...charts.windows} />
      <Panel
        title="Sleep duration by weekday"
        {...layout.weekdays}
        result={result}
        {...charts.weekdays}
      />
      <Panel
        title="Sleep stage composition"
        {...layout.stages}
        result={result}
        {...charts.stages}
      />
      <Panel
        title="Daytime stress vs following sleep"
        {...layout.stressSleep}
        result={result}
        {...charts.stressSleep}
      />
      <div className="panel-wide">
        <Panel title="Sleep duration distribution" result={result} {...charts.distribution} />
      </div>
    </>
  );
}
