"use client";
import { useId } from "react";
import { CalendarDays } from "lucide-react";
import type { Bucket } from "@/lib/api";
import { dateLabel } from "@/lib/dates";
import { rangePresets, type Preset } from "@/lib/filters";
import { useDashboard } from "@/features/shell/dashboard-context";

/**
 * The page's date range: a preset, the dates of a custom range, and the dates it covers. The shell keeps it in the URL.
 * An invalid custom range is reported here, next to the inputs that fix it.
 */
export function RangeControl({ showSpan = true }: { showSpan?: boolean }) {
  const id = useId();
  const { range } = useDashboard();
  const { preset, from, to, end, invalidStart, invalidEnd, errorId } = range;
  const invalid = invalidStart || invalidEnd;
  return (
    <div className="range-control">
      <div className="control-pill">
        <CalendarDays size={14} aria-hidden="true" />
        <label className="visually-hidden" htmlFor={`${id}-range`}>
          Date range
        </label>
        <select
          id={`${id}-range`}
          value={preset}
          onChange={(e) => range.setPreset(e.target.value as Preset)}
        >
          {rangePresets.map(([v, t]) => (
            <option key={v} value={v}>
              {t}
            </option>
          ))}
        </select>
      </div>
      {preset === "custom" ? (
        <div className="range-dates">
          <label className="visually-hidden" htmlFor={`${id}-start`}>
            Start date
          </label>
          <input
            id={`${id}-start`}
            aria-invalid={invalidStart || undefined}
            aria-describedby={invalidStart ? errorId : undefined}
            type="date"
            min="2000-01-01"
            max={to || undefined}
            value={from}
            onChange={(e) => range.setDates({ from: e.target.value })}
          />
          <span aria-hidden="true">to</span>
          <label className="visually-hidden" htmlFor={`${id}-end`}>
            End date
          </label>
          <input
            id={`${id}-end`}
            aria-invalid={invalidEnd || undefined}
            aria-describedby={invalidEnd ? errorId : undefined}
            type="date"
            min={from || undefined}
            max={end}
            value={to}
            onChange={(e) => range.setDates({ to: e.target.value })}
          />
        </div>
      ) : (
        showSpan &&
        from &&
        to && (
          <span className="range-span">
            {dateLabel(from)} – {dateLabel(to)}
          </span>
        )
      )}
      {invalid && (
        <p className="range-error" id={errorId} role="alert">
          Choose a valid start and end date.
        </p>
      )}
    </div>
  );
}

const buckets: [Bucket, string][] = [
  ["day", "Day"],
  ["week", "Week"],
  ["month", "Month"],
];

/** Day, week or month grouping for the page's trend charts, as a row of native radio buttons. */
export function GroupByControl() {
  const id = useId();
  const { selection, setBucket } = useDashboard();
  return (
    <div className="group-by" role="radiogroup" aria-labelledby={`${id}-label`}>
      <span id={`${id}-label`}>Group by</span>
      <div className="segmented">
        {buckets.map(([value, label]) => (
          <label key={value}>
            <input
              type="radio"
              name={`${id}-bucket`}
              value={value}
              checked={selection.bucket === value}
              onChange={() => setBucket(value)}
            />
            <span>{label}</span>
          </label>
        ))}
      </div>
    </div>
  );
}

/** The row that holds a page's date range and grouping, above the charts they change. */
export function PageFilters({ grouping = true }: { grouping?: boolean }) {
  return (
    <search className="page-filters" aria-label="Date filters">
      <RangeControl />
      {grouping && <GroupByControl />}
    </search>
  );
}

/** Content that reads the date range, held back while a custom range is invalid so the controls above can fix it. */
export function WhenRangeValid({ children }: { children: React.ReactNode }) {
  const { range } = useDashboard();
  return range.invalidStart || range.invalidEnd ? null : children;
}
