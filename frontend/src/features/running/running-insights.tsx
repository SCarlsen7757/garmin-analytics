"use client";
import { useMemo } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { queries } from "@/lib/queries";
import { countLabel, displayLabel } from "@/lib/format";
import type { InsightSelection } from "@/lib/selection";
import { Panel } from "@/components/insights/plot";
import { scatter } from "@/components/insights/charts";
import { type ThemeColor } from "@/components/insights/options";
import {
  RunPoint,
  lengthSpread,
  rhythmChart,
  startTimeChart,
  RunningView,
} from "@/features/running/running-charts";

export function RunningInsights({
  selection,
  view,
}: {
  selection: InsightSelection;
  view: RunningView;
}) {
  // The backend pairs each run's readings and groups start times in the configured zone.
  const result = useQuery({
    ...queries.runningInsights({ from: selection.from, to: selection.to }),
    placeholderData: keepPreviousData,
  });
  const charts = useMemo(() => {
    const insights = result.data;
    const period = insights?.period ?? { runs: [], heartRate: [], distance: [], climbing: [] };
    const runs = period.runs;
    const observations = (map: (run: RunPoint) => { x?: number | null; y?: number | null }) =>
      runs.map((run) => ({ date: run.date, name: run.name, ...map(run) }));
    const paceRelationship = (
      measure: "distance" | "climbing",
      unit: string,
      color: ThemeColor,
    ) => {
      const paired = period[measure];
      return {
        ...scatter(paired, unit, "min/km", color, {
          yFormat: (v) => displayLabel(v, "pace"),
          inverseY: true,
          headers: [
            measure === "distance" ? "Distance (km)" : "Climbing (m ascent/km)",
            "Pace (min/km)",
          ],
          readings: observations((run) => ({
            x: measure === "distance" ? run.distanceKm : run.climbPerKm,
            y: run.pace,
          })),
        }),
        subtitle: countLabel(paired.length, "run"),
      };
    };
    const lengths = runs.filter((r) => r.distanceKm != null);
    return {
      paceSubtitle: countLabel(period.heartRate.length, "run"),
      lengthSubtitle: countLabel(lengths.length, "run"),
      scatter: scatter(period.heartRate, "min/km", "bpm", "primary", {
        xFormat: (v) => displayLabel(v, "pace"),
        headers: ["Pace (min/km)", "Heart rate (bpm)"],
        readings: observations((run) => ({ x: run.pace, y: run.averageHr })),
      }),
      distance: lengthSpread(runs),
      distancePace: paceRelationship("distance", "km", "blue"),
      climbingPace: paceRelationship("climbing", "m ascent/km", "warn"),
      rhythm: rhythmChart(insights?.rhythm ?? []),
      startTime: startTimeChart(insights?.startWindows ?? [], insights?.timeZone ?? ""),
    };
  }, [result.data]);
  return (
    <>
      {view === "individual" && (
        <>
          <Panel
            title="Pace vs heart rate"
            subtitle={charts.paceSubtitle}
            result={result}
            {...charts.scatter}
          />
          <Panel
            title="Run length spread"
            subtitle={charts.lengthSubtitle}
            result={result}
            {...charts.distance}
          />
          <Panel title="Distance vs pace" result={result} {...charts.distancePace} />
          <Panel title="Climbing per kilometre vs pace" result={result} {...charts.climbingPace} />
        </>
      )}
      {view === "patterns" && (
        <>
          <Panel title="Weekly running rhythm" result={result} {...charts.rhythm} />
          <Panel title="When you start running" result={result} {...charts.startTime} />
        </>
      )}
    </>
  );
}
