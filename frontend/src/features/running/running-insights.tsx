"use client";
import { useMemo } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { api, unwrap } from "@/lib/api";
import { displayLabel } from "@/lib/format";
import { chartTheme } from "@/lib/chart-theme";
import type { InsightSelection } from "@/lib/selection";
import { Panel } from "@/components/insights/plot";
import { scatter } from "@/components/insights/charts";
import {
  RunPoint,
  lengthSpread,
  rhythmChart,
  startTimeChart,
  RunningView,
} from "@/features/running/running-charts";

export function RunningInsights({
  selection,
  view = "all",
}: {
  selection: InsightSelection;
  view?: RunningView;
}) {
  // The backend pairs each run's readings and groups start times in the configured zone.
  const result = useQuery({
    queryKey: ["series", "running-insights", selection.from, selection.to, selection.comparison],
    queryFn: ({ signal }) =>
      unwrap(api.GET("/api/insights/running", { signal, params: { query: selection } })),
    placeholderData: keepPreviousData,
    refetchInterval: 60000,
  });
  const charts = useMemo(() => {
    const theme = chartTheme();
    const insights = result.data;
    const empty = { runs: [], heartRate: [], distance: [], climbing: [] };
    const [current, previous] = [insights?.current ?? empty, insights?.comparison ?? empty];
    const data = { current: current.runs, previous: previous.runs };
    const groups = { current: current.heartRate, previous: previous.heartRate };
    const observations = (map: (run: RunPoint) => { x?: number | null; y?: number | null }) => ({
      current: data.current.map((run) => ({ date: run.date, name: run.name, ...map(run) })),
      previous: data.previous.map((run) => ({ date: run.date, name: run.name, ...map(run) })),
    });
    const paceRelationship = (measure: "distance" | "climbing", unit: string, color: string) => {
      const paired = { current: current[measure], previous: previous[measure] };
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
        subtitle: `${paired.current.length} runs`,
      };
    };
    const lengths = data.current.filter((r) => r.distanceKm != null);
    return {
      paceSubtitle: `${groups.current.length} runs`,
      lengthSubtitle: `${lengths.length} runs`,
      scatter: scatter(groups, "min/km", "bpm", theme.primary, {
        xFormat: (v) => displayLabel(v, "pace"),
        headers: ["Pace (min/km)", "Heart rate (bpm)"],
        readings: observations((run) => ({ x: run.pace, y: run.averageHr })),
      }),
      distance: lengthSpread(data),
      distancePace: paceRelationship("distance", "km", theme.blue),
      climbingPace: paceRelationship("climbing", "m ascent/km", theme.warn),
      rhythm: rhythmChart(insights?.rhythm ?? []),
      startTime: startTimeChart(insights?.startWindows ?? [], insights?.timeZone ?? ""),
    };
  }, [result.data]);
  return (
    <>
      {view !== "run-lengths" && view !== "patterns" && (
        <Panel
          title="Pace vs heart rate"
          subtitle={charts.paceSubtitle}
          result={result}
          {...charts.scatter}
        />
      )}
      {view !== "pace" && view !== "patterns" && (
        <Panel
          title="Run length spread"
          subtitle={charts.lengthSubtitle}
          result={result}
          {...charts.distance}
        />
      )}
      {(view === "all" || view === "individual") && (
        <>
          <Panel title="Distance vs pace" result={result} {...charts.distancePace} />
          <Panel title="Climbing per kilometre vs pace" result={result} {...charts.climbingPace} />
        </>
      )}
      {(view === "all" || view === "patterns") && (
        <>
          <Panel title="Weekly running rhythm" result={result} {...charts.rhythm} />
          <Panel title="When you start running" result={result} {...charts.startTime} />
        </>
      )}
    </>
  );
}
