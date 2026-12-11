"use client";
import { Fragment, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Flame } from "lucide-react";
import { api, unwrap } from "@/lib/api";
import { dateLabel, shift, weekStart } from "@/lib/dates";
import { moveInGrid } from "@/lib/grid-navigation";
import { useFitColumns } from "@/lib/use-fit-columns";
import { Button } from "@/components/ui/button";

// The strip shows at most half a year, in squares of at least this size.
const MAX_WEEKS = 26;
const MIN_CELL = 24;

export default function WeeklyStreak({ end }: { end: string }) {
  // The panel always renders, so the column count is known before the data arrives.
  const [measure, , fit] = useFitColumns<HTMLElement>(4, MIN_CELL);
  const [selected, setSelected] = useState("");
  // The one week in the tab order. Arrow keys move it, and it follows focus.
  const [active, setActive] = useState("");
  // The most recent weeks that fit the panel, up to MAX_WEEKS. Narrow screens show
  // fewer instead of scrolling. The backend counts the streak over the whole history.
  const columns = Math.min(MAX_WEEKS, Math.max(1, fit || MAX_WEEKS));
  const result = useQuery({
    queryKey: ["series", "weekly-streak", columns, end],
    queryFn: ({ signal }) =>
      unwrap(api.GET("/api/insights/streak", { signal, params: { query: { weeks: columns } } })),
    // Wait for the measured column count, so the range is not fetched twice.
    enabled: fit > 0,
    placeholderData: keepPreviousData,
  });
  // The server's current week anchors the strip, so its weeks and the count always line up.
  const current = result.data?.currentWeek ?? weekStart(end);
  const visibleStart = shift(current, -(columns - 1) * 7);
  const readings = new Map(result.data?.weeks.map((w) => [w.date, w.runs]));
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
  const gridTemplateColumns = `repeat(${columns}, minmax(${MIN_CELL}px, 1fr))`;
  const streak = result.data?.streak;
  return (
    <section ref={measure} className="panel weekly-streak">
      {/* The count leads; the caption is the heading, so it is read first. */}
      <div className="calendar-heading streak-heading">
        <div className={`streak-summary ${streak === 0 ? "streak-none" : ""}`}>
          <span className="streak-icon" aria-hidden="true">
            <Flame size={30} />
          </span>
          <div className="streak-summary-text">
            <h2 className="streak-title">Current running streak</h2>
            <strong className="streak-count">
              {streak == null ? "—" : `${streak} ${streak === 1 ? "week" : "weeks"}`}
            </strong>
          </div>
        </div>
        {/* Not a live region, for the same reason as the running calendar's readout. */}
        <span className="cell-readout">{selected ? label(selected) : ""}</span>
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
        <div className="streak-strip streak-loading" aria-busy="true">
          <div className="streak-track" aria-hidden="true" style={{ gridTemplateColumns }}>
            {weeks.map(({ date }) => (
              <Fragment key={date}>
                <span />
                <span className="calendar-pad" />
              </Fragment>
            ))}
          </div>
          <span className="streak-message streak-loading-label">Loading streak…</span>
        </div>
      ) : (
        <div className="streak-strip">
          <div
            className="streak-track"
            role="group"
            aria-label={`Weekly running streak over the last ${columns} weeks`}
            style={{ gridTemplateColumns }}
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
                          (readings.get(date) ?? 0) > 0 ? "var(--streak-on)" : "var(--streak-off)",
                      }}
                    />
                  </div>
                </Fragment>
              ))}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
