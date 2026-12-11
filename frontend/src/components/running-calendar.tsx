"use client";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Fragment, useLayoutEffect, useState } from "react";
import { api, unwrap } from "@/lib/api";
import { dateLabel, shift, weekStart } from "@/lib/dates";
import { shortWeekdays, valueLabel } from "@/lib/format";
import { moveInGrid } from "@/lib/grid-navigation";
import { Button } from "@/components/ui/button";

// The five shades of each calendar are the `--heat-<name>-<level>` tokens in globals.css.
const heat = (name: string) => Array.from({ length: 5 }, (_, i) => `var(--heat-${name}-${i})`);
const runningColors = heat("running");
const walkingColors = heat("walking");
const sleepColors = heat("sleep");

// What the calendar counts. Kinds with `bands` use fixed thresholds instead of shading relative to
// the busiest day: sleep score has a meaningful 0 to 100 scale, and a longer streak is not "better". Each day is shaded relative to the busiest day, or to a high
// percentile where a few extreme days (a hike, a marathon) would wash out everyday differences.
const kinds = {
  running: {
    metric: "distance",
    title: "Running calendar",
    unit: "km",
    none: "No recorded run",
    subject: "Running distance",
    colors: runningColors,
    percentile: 1,
  },
  walking: {
    metric: "steps",
    title: "Walking calendar",
    unit: "steps",
    none: "No steps recorded",
    subject: "Steps",
    colors: walkingColors,
    percentile: 0.95,
  },
  sleep: {
    metric: "sleepScore",
    title: "Sleep calendar",
    unit: "score",
    none: "No sleep score",
    subject: "Sleep score",
    colors: sleepColors,
    percentile: 1,
    // Garmin's sleep score ranges: poor under 60, fair 60-79, good 80-89, excellent 90+.
    bands: [
      { from: 0, name: "Poor" },
      { from: 60, name: "Fair" },
      { from: 80, name: "Good" },
      { from: 90, name: "Excellent" },
    ],
  },
};
type Kind = (typeof kinds)[keyof typeof kinds] & { bands?: { from: number; name: string }[] };

// Every other weekday is labelled, Monday to Friday.
const weekdays = shortWeekdays.map((day, i) => (i % 2 === 0 && i < 5 ? day : ""));

// Shows the last 12 months or one calendar year, and both stretch the same week
// grid across the panel, so switching between them keeps the same look.
export default function RunningCalendar({
  end,
  earliest,
  kind = "running",
}: {
  end: string;
  earliest?: string | null;
  kind?: keyof typeof kinds;
}) {
  const { metric, title, unit, none, subject, colors, percentile, bands } = kinds[kind] as Kind;
  const [selected, setSelected] = useState("");
  // The one day in the tab order. Arrow keys move it, and it follows focus.
  const [active, setActive] = useState("");
  const [year, setYear] = useState("");
  const [scroll, setScroll] = useState<HTMLDivElement | null>(null);
  const lastDay = year ? `${year}-12-31` : end;
  const from = year ? `${year}-01-01` : shift(end, -364);
  const to = lastDay < end ? lastDay : end;
  const start = weekStart(from);
  const columns =
    (new Date(`${weekStart(lastDay)}T12:00:00Z`).getTime() -
      new Date(`${start}T12:00:00Z`).getTime()) /
      (7 * 86400000) +
    1;
  const years = Array.from(
    { length: Number(end.slice(0, 4)) - Number((earliest ?? end).slice(0, 4)) + 1 },
    (_, i) => String(Number(end.slice(0, 4)) - i),
  );
  const result = useQuery({
    queryKey: ["series", "running-calendar", metric, from, to],
    queryFn: ({ signal }) =>
      unwrap(
        api.GET("/api/series", {
          signal,
          params: {
            query: {
              metrics: metric,
              from: from,
              to,
              bucket: "day",
            },
          },
        }),
      ),
    placeholderData: keepPreviousData,
  });
  // Start at the latest week when the grid first appears and when the year changes, and leave the
  // scroll position alone after that.
  useLayoutEffect(() => {
    if (!scroll) return;
    const days = scroll.querySelectorAll(".calendar-day");
    const lastDate = days[days.length - 1];
    if (lastDate)
      scroll.scrollBy({
        left: lastDate.getBoundingClientRect().right - scroll.getBoundingClientRect().right,
        behavior: "instant",
      });
  }, [scroll, year]);
  const points = result.data?.series[0]?.points ?? [];
  const readings = new Map(points.map((p) => [p.date, p.value]));
  const sorted = points
    .map((p) => p.value ?? 0)
    .filter((v) => v > 0)
    .sort((a, b) => a - b);
  const max = sorted.length ? sorted[Math.ceil(sorted.length * percentile) - 1] : 0;
  const band = (value: number) => bands?.findLast((b) => value >= b.from);
  const amount = (value: number | null | undefined) =>
    value == null
      ? none
      : bands
        ? `Score ${valueLabel(value, unit)} (${band(value)?.name.toLowerCase()})`
        : `${valueLabel(value, unit)} ${unit}`;
  const selectedLabel =
    selected >= from && selected <= to
      ? dateLabel(selected) + ": " + amount(readings.get(selected))
      : "";
  const gridStyle = {
    gridTemplateColumns: `28px repeat(${columns}, minmax(var(--heat-cell, 12px), 1fr))`,
  };
  const tabDate = active >= from && active <= to ? active : to;
  // Visual key only. Every day's button name already carries its value.
  const legend = (
    <div className="calendar-legend" aria-hidden="true">
      {bands ? (
        [{ name: "No score" }, ...bands].map(({ name }, level) => (
          <span key={name}>
            <span className="calendar-legend-swatch" style={{ backgroundColor: colors[level] }} />
            {name}
          </span>
        ))
      ) : (
        <>
          Less
          {colors.map((color) => (
            <span
              className="calendar-legend-swatch"
              key={color}
              style={{ backgroundColor: color }}
            />
          ))}
          More
        </>
      )}
    </div>
  );
  return (
    <section className="panel running-calendar">
      <div className="calendar-heading">
        <h2>{title}</h2>
        {/* The selected day as text. Not a live region: a focused day already announces the same name, and hovering
            would make a screen reader read out every day the pointer crosses. */}
        <span className="cell-readout">{selectedLabel}</span>
        <select
          className="calendar-year"
          aria-label="Calendar year"
          value={year}
          onChange={(e) => setYear(e.target.value)}
        >
          <option value="">Last 12 months</option>
          {years.map((y) => (
            <option key={y} value={y}>
              {y}
            </option>
          ))}
        </select>
      </div>
      {result.isError ? (
        <div className="chart-empty" role="alert">
          Could not load the {kind} calendar.
          <Button variant="outline" onClick={() => result.refetch()}>
            Retry
          </Button>
        </div>
      ) : result.isLoading ? (
        // The same empty grid as the loaded one, so the panel keeps its height.
        <>
          <div className="calendar-scroll calendar-loading" aria-busy="true">
            <div className="calendar-grid" style={gridStyle} aria-hidden="true">
              <span />
              {weekdays.map((day, i) => (
                <span className="calendar-weekday" key={i}>
                  {day}
                </span>
              ))}
              {Array.from({ length: columns }, (_, week) => (
                <Fragment key={week}>
                  <span />
                  {Array.from({ length: 7 }, (_, day) => (
                    <span className="calendar-pad" key={day} />
                  ))}
                </Fragment>
              ))}
            </div>
            <span className="calendar-loading-label">Loading {kind} calendar…</span>
          </div>
          {legend}
        </>
      ) : (
        <>
          <div
            ref={setScroll}
            className="calendar-scroll"
            role="region"
            aria-label={`${subject} by day, ${year || "last 12 months"}`}
          >
            <div
              className="calendar-grid"
              role="group"
              aria-label={title}
              style={gridStyle}
              onKeyDown={(event) =>
                moveInGrid(event, { ArrowUp: -1, ArrowDown: 1, ArrowLeft: -7, ArrowRight: 7 })
              }
            >
              <span aria-hidden="true" />
              {weekdays.map((day, i) => (
                <span className="calendar-weekday" aria-hidden="true" key={i}>
                  {day}
                </span>
              ))}
              {Array.from({ length: columns }, (_, week) => {
                const monday = shift(start, week * 7);
                const middle = shift(monday, 3);
                const month = middle.slice(0, 7);
                const previousMonth = shift(monday, -4).slice(0, 7);
                const monthLabel =
                  week > 0 && month !== previousMonth && middle <= lastDay
                    ? new Date(middle + "T12:00:00Z").toLocaleDateString("en-GB", {
                        month: "short",
                        timeZone: "UTC",
                      })
                    : "";
                return (
                  <div className="calendar-week" key={monday}>
                    <span className="calendar-month-label" aria-hidden="true">
                      {monthLabel}
                    </span>
                    {Array.from({ length: 7 }, (_, day) => {
                      const date = shift(monday, day);
                      if (date < from || date > to)
                        return <span className="calendar-pad" aria-hidden="true" key={date} />;
                      const value = readings.get(date);
                      const level =
                        value == null || value <= 0
                          ? 0
                          : bands
                            ? 1 + bands.findLastIndex((b) => value >= b.from)
                            : Math.min(4, Math.ceil((value / max) * 4));
                      return (
                        <div className="calendar-cell" key={date}>
                          <button
                            type="button"
                            className="calendar-day"
                            aria-label={dateLabel(date) + ": " + amount(value)}
                            tabIndex={date === tabDate ? 0 : -1}
                            onClick={() => setSelected(date)}
                            onFocus={() => {
                              setActive(date);
                              setSelected(date);
                            }}
                            onPointerEnter={() => setSelected(date)}
                            style={{ backgroundColor: colors[level] }}
                          />
                        </div>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          </div>
          {legend}
        </>
      )}
    </section>
  );
}
