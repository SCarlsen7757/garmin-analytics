"use client";
import { useDashboard } from "@/features/shell/dashboard-context";
import { lazy, Suspense, useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { type Schema } from "@/lib/api";
import { dateLabel } from "@/lib/dates";
import { LoadingPanel } from "@/components/loading-panel";
import type { Selection } from "@/lib/selection";
import { SeriesPanel } from "@/components/series-panel";
import { useMetrics } from "@/lib/use-metrics";
import { GroupByControl, RangeControl, WhenRangeValid } from "@/components/date-controls";

const ExplorerInsight = lazy(() =>
  import("./explorer-insight").then((m) => ({ default: m.ExplorerInsight })),
);
export function Explorer({ selection }: { selection: Selection }) {
  const controlId = useId();
  const metrics = useMetrics();
  const [first, setFirst] = useState("sleep");
  const [second, setSecond] = useState("restingHr");
  const [type, setType] = useState<"auto" | "line" | "bar">("auto");
  const [view, setView] = useState<"trend" | "relationship" | "distribution">("trend");
  const selected = [first, ...(second && view !== "distribution" ? [second] : [])]
    .map((id) => metrics.data?.find((metric) => metric.id === id))
    .filter((metric): metric is Schema<"MetricDefinition"> => !!metric);
  return (
    <>
      <div className="panel explorer-controls">
        <div>
          <h2>Select measurements</h2>
          <p>
            {view === "trend"
              ? "Compare trends in separate plots with the same dates."
              : view === "relationship"
                ? "Pair two measurements from the same day."
                : "Explore the spread of daily readings for one measurement."}
          </p>
        </div>
        <search className="explorer-dates" aria-label="Date filters">
          {/* The dates show in the line under this panel. */}
          <RangeControl showSpan={false} />
          {view === "trend" && <GroupByControl />}
        </search>
        <div className="explorer-selectors">
          <div className="explorer-select">
            <label htmlFor={`${controlId}-view`}>View</label>
            <select
              id={`${controlId}-view`}
              value={view}
              onChange={(e) => setView(e.target.value as typeof view)}
            >
              <option value="trend">Trend</option>
              <option value="relationship">Relationship</option>
              <option value="distribution">Distribution</option>
            </select>
          </div>
          <div className="explorer-select">
            <label htmlFor={`${controlId}-first`}>First metric</label>
            <select
              id={`${controlId}-first`}
              value={first}
              onChange={(e) => {
                setFirst(e.target.value);
                if (second === e.target.value) setSecond("");
              }}
            >
              {metrics.data?.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>
          </div>
          {view !== "distribution" && (
            <>
              <span className="plus">+</span>
              <div className="explorer-select">
                <label htmlFor={`${controlId}-second`}>Second metric</label>
                <select
                  id={`${controlId}-second`}
                  value={second}
                  onChange={(e) => setSecond(e.target.value)}
                >
                  <option value="">None</option>
                  {metrics.data
                    ?.filter((m) => m.id !== first)
                    .map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.label}
                      </option>
                    ))}
                </select>
              </div>
            </>
          )}
          {view === "trend" && (
            <div className="explorer-select">
              <label htmlFor={`${controlId}-display`}>Display</label>
              <select
                id={`${controlId}-display`}
                value={type}
                onChange={(e) => setType(e.target.value as typeof type)}
              >
                <option value="auto">Automatic</option>
                <option value="line">Line chart</option>
                <option value="bar">Bar chart</option>
              </select>
            </div>
          )}
        </div>
      </div>
      <WhenRangeValid>
        <p className="muted-hint">
          {selection.from &&
            selection.to &&
            `${dateLabel(selection.from)} – ${dateLabel(selection.to)}`}
          {view !== "trend" ? " · Uses daily readings." : ""}
        </p>
        {metrics.isError ? (
          <div className="notice" role="alert">
            Could not load measurements. <Button onClick={() => metrics.refetch()}>Retry</Button>
          </div>
        ) : metrics.isLoading ? (
          <div className={view === "trend" ? "two-col" : undefined}>
            <LoadingPanel>Loading measurements…</LoadingPanel>
            {view === "trend" && second && <LoadingPanel />}
          </div>
        ) : view === "trend" ? (
          <div className="two-col">
            {selected.map((metric) => (
              <SeriesPanel
                key={metric.id}
                title={metric.label}
                ids={metric.id}
                selection={selection}
                subtitle={`${selection.bucket === "day" ? "Daily" : selection.bucket === "week" ? "Weekly" : "Monthly"} ${metric.aggregation === "sum" ? "total" : metric.aggregation === "max" ? "maximum" : metric.aggregation === "weighted" ? "weighted average" : "mean of available observations"}`}
                type={
                  type === "auto"
                    ? metric.aggregation === "sum" || metric.aggregation === "max"
                      ? "bar"
                      : "line"
                    : type
                }
                inverseValueAxis={metric.id === "pace"}
              />
            ))}
          </div>
        ) : view === "relationship" && selected.length < 2 ? (
          <div className="panel">Select a second measurement to explore a relationship.</div>
        ) : (
          <section aria-labelledby={`${controlId}-insight`}>
            <h2 className="visually-hidden" id={`${controlId}-insight`}>
              {view === "relationship" ? "Relationship" : "Distribution"}
            </h2>
            <Suspense fallback={<LoadingPanel />}>
              {selection.from && selection.to ? (
                <ExplorerInsight metrics={selected} view={view} selection={selection} />
              ) : (
                <LoadingPanel />
              )}
            </Suspense>
          </section>
        )}
      </WhenRangeValid>
      <p className="muted-hint">
        These are observations, not explanations of cause. Chart selections are temporary in this
        release.
      </p>
    </>
  );
}

export function ExplorerPage() {
  const { selection } = useDashboard();
  return <Explorer selection={selection} />;
}
