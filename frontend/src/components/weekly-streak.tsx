"use client";
import { Fragment, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { api, unwrap } from "@/lib/api";
import { dateLabel, shift } from "@/lib/dates";
import { moveInGrid } from "@/lib/grid-navigation";
import { runningStreak, weekStart } from "@/lib/running-streak";
import { useFitColumns } from "@/lib/use-fit-columns";
import { Button } from "@/components/ui/button";

export default function WeeklyStreak({ end, earliest }: { end: string; earliest?: string | null }) {
  // The panel always renders, so the column count is known before the data arrives.
  const [measure, , fit] = useFitColumns<HTMLElement>(4);
  const [selected, setSelected] = useState("");
  // The one week in the tab order. Arrow keys move it, and it follows focus.
  const [active, setActive] = useState("");
  const current = weekStart(end);
  // As many recent weeks as fit the panel, and narrow screens show fewer instead
  // of scrolling. The streak count still uses the full history fetched below.
  const columns = Math.max(1, fit || 52);
  const visibleStart = shift(current, -(columns - 1) * 7);
  const from = earliest && earliest < visibleStart ? earliest : visibleStart;
  const result = useQuery({
    queryKey: ["series", "weekly-streak", from, end],
    queryFn: ({ signal }) =>
      unwrap(
        api.GET("/api/series", {
          signal,
          params: { query: { metrics: "runs", from, to: end, bucket: "week", comparison: "none" } },
        }),
      ),
    // Wait for the measured column count, so the range is not fetched twice.
    enabled: fit > 0,
    placeholderData: keepPreviousData,
    refetchInterval: 60000,
  });
  const points = result.data?.series[0]?.points ?? [];
  const readings = new Map(points.map((p) => [p.date, p.value]));
  const label = (date: string) => {
    const count = readings.get(date);
    return `Week of ${dateLabel(date)}: ${count == null ? "No recorded runs" : `${count} ${count === 1 ? "run" : "runs"}`}`;
  };
  const weeks = Array.from({ length: columns }, (_, i) => {
    const date = shift(visibleStart, i * 7);
    const monthLabel =
      i === 0 || date.slice(0, 7) !== shift(date, -7).slice(0, 7)
        ? new Date(date + "T12:00:00Z").toLocaleDateString("en-GB", {
            month: "short",
            timeZone: "UTC",
          })
        : "";
    return { date, monthLabel };
  });
  const tabDate = active >= visibleStart && active <= current ? active : current;
  const legend = (
    <div className="calendar-legend" aria-hidden="true">
      <span>
        <span className="calendar-legend-swatch" style={{ backgroundColor: "var(--streak-off)" }} />
        No runs
      </span>
      <span>
        <span className="calendar-legend-swatch" style={{ backgroundColor: "var(--streak-on)" }} />1
        or more runs
      </span>
    </div>
  );
  return (
    <section ref={measure} className="panel weekly-streak">
      <div className="calendar-heading">
        <h2>Weekly streak</h2>
        {result.isSuccess && (
          <strong className="streak-count">{runningStreak(points, end)} weeks</strong>
        )}
        <span role="status">{selected ? label(selected) : ""}</span>
      </div>
      {result.isError ? (
        <div role="alert" className="streak-message">
          Could not load streak.
          <Button size="sm" variant="ghost" onClick={() => result.refetch()}>
            Retry
          </Button>
        </div>
      ) : result.isPending ? (
        // The same empty strip as the loaded one, so the panel keeps its height.
        <>
          <div className="streak-strip streak-loading" aria-busy="true">
            <div
              className="streak-track"
              aria-hidden="true"
              style={{
                gridTemplateColumns: `repeat(${columns}, minmax(var(--heat-cell, 12px), 1fr))`,
              }}
            >
              {weeks.map(({ date }) => (
                <Fragment key={date}>
                  <span />
                  <span className="calendar-pad" />
                </Fragment>
              ))}
            </div>
            <span className="streak-message streak-loading-label">Loading streak…</span>
          </div>
          {legend}
        </>
      ) : (
        <>
          <div className="streak-strip">
            <div
              className="streak-track"
              role="group"
              aria-label={`Weekly running streak over the last ${columns} weeks`}
              style={{
                gridTemplateColumns: `repeat(${columns}, minmax(var(--heat-cell, 12px), 1fr))`,
              }}
              onKeyDown={(event) => moveInGrid(event, { ArrowLeft: -1, ArrowRight: 1 })}
            >
              <div className="calendar-week">
                {weeks.map(({ date, monthLabel }) => (
                  <Fragment key={date}>
                    <span className="calendar-month-label" aria-hidden="true">
                      {monthLabel}
                    </span>
                    <div className="calendar-cell">
                      <button
                        type="button"
                        className={`calendar-day ${date === current ? "streak-current" : ""}`}
                        aria-label={label(date)}
                        tabIndex={date === tabDate ? 0 : -1}
                        onClick={() => setSelected(date)}
                        onFocus={() => {
                          setActive(date);
                          setSelected(date);
                        }}
                        onPointerEnter={() => setSelected(date)}
                        style={{
                          backgroundColor:
                            (readings.get(date) ?? 0) > 0
                              ? "var(--streak-on)"
                              : "var(--streak-off)",
                        }}
                      />
                    </div>
                  </Fragment>
                ))}
              </div>
            </div>
          </div>
          {legend}
        </>
      )}
    </section>
  );
}
