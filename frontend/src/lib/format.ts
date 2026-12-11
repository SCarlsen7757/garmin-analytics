import type { Bucket, DisplayKind } from "./api";
import { dateLabel, daysBetween, monthLabel } from "./dates";

// Every user-facing number, duration and time of day is formatted here, in British English.

export const weekdays = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
] as const;
export const shortWeekdays = weekdays.map((day) => day.slice(0, 3));

// A share from 0 to 1 as a whole percentage, rounded down so unfinished work never reads 100%.
export function percentLabel(share: number) {
  return `${Math.floor(Math.min(Math.max(share, 0), 1) * 100)}%`;
}

// A percentage from 0 to 100 with one decimal, such as a chart's share of a total: "42.5%".
export function percentageLabel(percent: number) {
  return `${percent.toFixed(1)}%`;
}

// A count with its noun: "1 run", "2 runs", "1,204 nights".
export function countLabel(count: number, singular: string, plural = `${singular}s`) {
  return `${formatNumber(count)} ${count === 1 ? singular : plural}`;
}

// How often a grouping of readings occurs, to open a chart's subtitle: "Daily", "Weekly" or "Monthly".
export function bucketLabel(bucket: Bucket) {
  return { day: "Daily", week: "Weekly", month: "Monthly" }[bucket];
}

// The month of a column in a strip of weeks, shown only where it differs from the previous column's
// month, so each label marks where a month starts.
export function newMonthLabel(date: string, previous: string) {
  return date.slice(0, 7) !== previous.slice(0, 7) ? monthLabel(date) : "";
}

export function formatNumber(value: number, maximumFractionDigits = 2) {
  return value.toLocaleString("en-GB", { maximumFractionDigits });
}

// Formats a value as its metric's display kind says. Plain numbers keep one decimal for km and kg.
export function displayLabel(value: number | null | undefined, display: DisplayKind, unit = "") {
  if (value == null) return "—";
  switch (display) {
    case "pace": {
      const seconds = Math.round(value * 60);
      return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
    }
    case "hours": {
      const minutes = Math.round(value * 60);
      return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
    }
    case "clock-time":
    case "clock-time-from-noon": {
      const minutes =
        Math.round((value + (display === "clock-time-from-noon" ? 12 : 0)) * 60) % 1440;
      return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
    }
  }
  return formatNumber(value, unit === "km" || unit === "kg" ? 1 : 0);
}

// A plain number in the given unit.
export function valueLabel(value: number | null | undefined, unit: string) {
  return displayLabel(value, "number", unit);
}

// Durations and times of day carry their unit in the value itself.
export const showsUnit = (display: DisplayKind) => display === "number" || display === "pace";

// A value with its unit after it, where the display kind does not already show one.
export function withUnit(value: number | null | undefined, display: DisplayKind, unit = "") {
  const label = displayLabel(value, display, unit);
  return value != null && unit && showsUnit(display) ? `${label} ${unit}` : label;
}

// Stopwatch-style duration: "6:50" under an hour, "1:02:05" from an hour up.
export function durationLabel(seconds: number | null | undefined) {
  if (seconds == null) return "—";
  const total = Math.round(seconds);
  const pad = (n: number) => String(n).padStart(2, "0");
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  return h ? `${h}:${pad(m)}:${pad(total % 60)}` : `${m}:${pad(total % 60)}`;
}

// Elapsed time in words: "4.2s", "3m 5s", "1h 12m".
export function elapsedLabel(seconds?: number | null) {
  if (seconds == null) return "—";
  if (seconds < 60) return `${seconds.toFixed(1)}s`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ${Math.floor(seconds % 60)}s`;
  return `${Math.floor(seconds / 3600)}h ${Math.floor((seconds % 3600) / 60)}m`;
}

// The time of day of an instant in the configured zone, such as "07:15".
export function timeOfDay(instant: string | Date, timeZone?: string) {
  return new Date(instant).toLocaleTimeString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone,
  });
}

// An instant to the second, such as "09 Dec, 18:52:17", in the configured zone.
export function timestampLabel(value: string | null | undefined, timeZone?: string) {
  return value
    ? new Date(value).toLocaleString("en-GB", {
        timeZone,
        day: "2-digit",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      })
    : "—";
}

const isoDate = /^\d{4}-\d{2}-\d{2}/;

// Whether dated labels run for more than a year (the one-year period stays within it), so month
// and day alone would repeat across years.
export function spansYears(dates: string[]) {
  let first: string | undefined;
  let last: string | undefined;
  for (const date of dates) {
    if (!isoDate.test(date)) return false;
    const day = date.slice(0, 10);
    if (!first || day < first) first = day;
    if (!last || day > last) last = day;
  }
  if (!first || !last) return false;
  return daysBetween(first, last) > 366;
}

// Labels for a category axis of dates. Up to a year they read "03-14", as before. Longer axes
// carry the year on every label, since ECharts picks which labels stay visible: "Mar 2024" when
// every date starts a month (monthly buckets), otherwise the full date. Other labels pass through.
export function dateAxisLabeler(labels: string[]) {
  const long = spansYears(labels);
  const monthly = long && labels.every((label) => label.slice(8, 10) === "01");
  return (label: string) => {
    if (!isoDate.test(label)) return label;
    if (!long) return label.slice(5, 10);
    return monthly ? monthLabel(label, true) : dateLabel(label);
  };
}

// The ECharts label template for a time axis of dates. Up to a year it reads "03-14", as before.
// Longer axes name the year on 1 January and the month on the 1st, so ticks stop all reading "01-01".
export function timeAxisLabelTemplate(dates: string[]) {
  return spansYears(dates) ? { year: "{yyyy}", month: "{MMM}", day: "{MM}-{dd}" } : "{MM}-{dd}";
}
