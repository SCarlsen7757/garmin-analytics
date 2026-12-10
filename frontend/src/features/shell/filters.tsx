"use client";
import { CalendarDays } from "lucide-react";
import type { Bucket } from "@/lib/api";
import { dateLabel } from "@/lib/dates";
import { rangePresets } from "@/lib/filters";

type Dates = { from: string; to: string };

/** The header's date range and grouping controls. */
export function Filters({
  controlId,
  page,
  isRunList,
  preset,
  onPreset,
  dates,
  onDates,
  rangeEnd,
  invalidStart,
  invalidEnd,
  dateErrorId,
  bucket,
  onBucket,
}: {
  controlId: string;
  page: string;
  isRunList: boolean;
  preset: string;
  onPreset: (preset: string) => void;
  dates: Dates;
  onDates: (dates: Partial<Dates>) => void;
  rangeEnd?: string;
  invalidStart: boolean;
  invalidEnd: boolean;
  dateErrorId: string;
  bucket: Bucket;
  onBucket: (bucket: Bucket) => void;
}) {
  return (
    <search className="header-search">
      <div className="filter-bar">
        <div className="filter-control">
          <CalendarDays size={15} aria-hidden="true" />
          <label className="visually-hidden" htmlFor={`${controlId}-date-range`}>
            Date range
          </label>
          <select
            id={`${controlId}-date-range`}
            value={preset}
            onChange={(e) => onPreset(e.target.value)}
          >
            {rangePresets.map(([v, t]) => (
              <option key={v} value={v}>
                {t}
              </option>
            ))}
          </select>
        </div>
        {preset !== "custom" &&
          rangeEnd &&
          ["running", "sleep", "health"].includes(page) &&
          !isRunList && (
            <span className="filter-range">
              {dateLabel(dates.from)} – {dateLabel(dates.to)}
            </span>
          )}
        {preset === "custom" && (
          <>
            <label className="visually-hidden" htmlFor={`${controlId}-start-date`}>
              Start date
            </label>
            <input
              id={`${controlId}-start-date`}
              aria-invalid={invalidStart || undefined}
              aria-describedby={invalidStart ? dateErrorId : undefined}
              type="date"
              min="2000-01-01"
              max={dates.to || undefined}
              value={dates.from}
              onChange={(e) => onDates({ from: e.target.value })}
            />
            <span aria-hidden="true">to</span>
            <label className="visually-hidden" htmlFor={`${controlId}-end-date`}>
              End date
            </label>
            <input
              id={`${controlId}-end-date`}
              aria-invalid={invalidEnd || undefined}
              aria-describedby={invalidEnd ? dateErrorId : undefined}
              type="date"
              min={dates.from || undefined}
              max={rangeEnd}
              value={dates.to}
              onChange={(e) => onDates({ to: e.target.value })}
            />
          </>
        )}
        {!isRunList && (
          <div className="filter-control">
            <label htmlFor={`${controlId}-bucket`}>Group by</label>
            <select
              id={`${controlId}-bucket`}
              value={bucket}
              onChange={(e) => onBucket(e.target.value as Bucket)}
            >
              <option value="day">Day</option>
              <option value="week">Week</option>
              <option value="month">Month</option>
            </select>
          </div>
        )}
      </div>
    </search>
  );
}
