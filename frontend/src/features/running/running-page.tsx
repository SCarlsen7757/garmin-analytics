"use client";
import { lazy } from "react";
import RunningCalendar from "@/components/running-calendar";
import { SeriesPanel } from "@/components/series-panel";
import { InsightGroup } from "@/components/insight-group";
import { useDashboard } from "@/features/shell/dashboard-context";
import { RunsLink } from "@/features/running/run-list";
import { PageFilters, WhenRangeValid } from "@/components/date-controls";

const RunningInsights = lazy(() =>
  import("./running-insights").then((m) => ({ default: m.RunningInsights })),
);

export const runningMetricLabels = { distance: "Distance", pace: "Pace", runHr: "Heart rate" };

export function RunningPage() {
  const { selection, end, earliest, runsHref } = useDashboard();
  const period = { day: "Daily", week: "Weekly", month: "Monthly" }[selection.bucket] ?? "Period";
  return (
    <>
      <div className="running-charts">
        {end && <RunningCalendar end={end} earliest={earliest} />}
        {/* The calendar keeps its own year; the range below sets the dates of every chart after it. */}
        <PageFilters />
        <WhenRangeValid>
          <section aria-labelledby="running-volume-title" className="running-chart-group">
            <div className="running-group-heading">
              <h2 id="running-volume-title">Training volume</h2>
            </div>
            <div className="two-col">
              {[
                { title: "Distance", ids: "distance", subtitle: `${period} total distance` },
                { title: "Run frequency", ids: "runs", subtitle: `${period} number of runs` },
                {
                  title: "Time on feet",
                  ids: "duration",
                  subtitle: `${period} total running time`,
                },
                {
                  title: "Elevation gain",
                  ids: "elevation",
                  subtitle: `${period} recorded ascent`,
                },
              ].map((chart) => (
                <SeriesPanel
                  key={chart.ids}
                  {...chart}
                  headingLevel={3}
                  selection={selection}
                  type="bar"
                  metricLabels={runningMetricLabels}
                />
              ))}
            </div>
          </section>
          <section aria-labelledby="running-trends-title" className="running-chart-group">
            <div className="running-group-heading">
              <h2 id="running-trends-title">Pace & heart rate</h2>
              <p>
                Separate scales, the same dates. Terrain and the mix of easy and hard runs affect
                both.
              </p>
            </div>
            <div className="two-col">
              <SeriesPanel
                headingLevel={3}
                title="Average pace"
                metricLabels={runningMetricLabels}
                ids="pace"
                subtitle={`${period} distance-weighted pace · faster is higher`}
                selection={selection}
                inverseValueAxis
                linePresentation="area"
              />
              <SeriesPanel
                headingLevel={3}
                title="Average heart rate"
                metricLabels={runningMetricLabels}
                ids="runHr"
                subtitle={`${period} time-weighted heart rate`}
                selection={selection}
                linePresentation="area"
              />
            </div>
          </section>
          <section aria-labelledby="running-insights-title" className="running-chart-group">
            <div className="running-group-heading">
              <h2 id="running-insights-title">Individual runs</h2>
              <p>Each dot is one run in the selected period, regardless of the grouping above.</p>
            </div>
            <div className="two-col">
              <InsightGroup heights={[280, 280, 280, 280]} selection={selection}>
                <RunningInsights selection={selection} view="individual" />
              </InsightGroup>
            </div>
          </section>
          <section aria-labelledby="running-patterns-title" className="running-chart-group">
            <div className="running-group-heading">
              <h2 id="running-patterns-title">Running patterns</h2>
              <p>Weekday and start-time patterns across all runs in the selected date range.</p>
            </div>
            <div className="two-col">
              <InsightGroup heights={[280, 280]} selection={selection}>
                <RunningInsights selection={selection} view="patterns" />
              </InsightGroup>
            </div>
          </section>
        </WhenRangeValid>
      </div>
      <WhenRangeValid>
        <RunsLink selection={selection} href={runsHref} />
      </WhenRangeValid>
    </>
  );
}
