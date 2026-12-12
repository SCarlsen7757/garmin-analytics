"use client";
import { useMemo } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { queries } from "@/lib/queries";
import type { InsightSelection } from "@/lib/selection";
import { Panel } from "@/components/insights/plot";
import { countLabel } from "@/lib/format";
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
    ...queries.sleepInsights({ from: selection.from, to: selection.to }),
    placeholderData: keepPreviousData,
  });
  const charts = useMemo(() => {
    const data = result.data?.readings ?? {};
    const sleep = result.data;
    const nights = data.sleep ?? [];
    const count = nights.filter((p) => p.value != null && Number.isFinite(p.value)).length;
    return {
      windows: sleepTimeline(data, sleep?.windows ?? []),
      weekdays: sleepSpread(nights),
      stages: stageRadar(sleep?.composition ?? { count: 0, hours: [], shares: [] }),
      stressSleep: stressSleepChart(data, sleep?.stressBeforeSleep ?? []),
      distribution: {
        ...histogram(sleep?.distribution ?? [], nights, "h", "hours", "night", "sleep"),
        subtitle: countLabel(count, "night"),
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
