import type { Bucket } from "@/lib/api";
import { isValidDate, range, shift } from "@/lib/dates";
import { emptyDates } from "@/lib/selection";

export const rangePresets = [
  ["week", "This week"],
  ["lastWeek", "Last week"],
  ["fourWeeks", "Last 4 weeks"],
  ["quarter", "Last 3 months"],
  ["year", "Last year"],
  ["all", "All history"],
  ["custom", "Custom range"],
] as const;
export type Preset = (typeof rangePresets)[number][0];
const buckets: readonly string[] = ["day", "week", "month"];
const defaultPreset: Preset = "quarter";
const isPreset = (value: string | null): value is Preset =>
  rangePresets.some(([id]) => id === value);

/** The date filters a page keeps in its URL: a range preset, the dates of a custom range, and the grouping. */
export type Filters = { preset: Preset; from: string; to: string; bucket: Bucket };

export function readFilters(
  params: { get(name: string): string | null },
  defaultBucket: Bucket,
): Filters {
  const range = params.get("range");
  const preset = isPreset(range) ? range : defaultPreset;
  const bucket = params.get("bucket");
  return {
    preset,
    from: preset === "custom" ? (params.get("from") ?? "") : "",
    to: preset === "custom" ? (params.get("to") ?? "") : "",
    bucket: bucket && buckets.includes(bucket) ? (bucket as Bucket) : defaultBucket,
  };
}

/** The query string for filters. Defaults are left out, so a plain link opens the default view. */
export function filterQuery(filters: Filters, defaultBucket: Bucket) {
  const query = new URLSearchParams();
  if (filters.preset !== defaultPreset) query.set("range", filters.preset);
  if (filters.preset === "custom") {
    query.set("from", filters.from);
    query.set("to", filters.to);
  }
  if (filters.bucket !== defaultBucket) query.set("bucket", filters.bucket);
  const text = query.toString();
  return text ? `?${text}` : "";
}

/** Sleep, Health and Explorer share their filters; Running and the run list share theirs. */
export function filterGroup(page: string) {
  return page === "running"
    ? "running"
    : ["sleep", "health", "explorer"].includes(page)
      ? "daily"
      : undefined;
}

// A real "YYYY-MM-DD" date: not "2026-02-30", which Date would roll over into March.
export function isCalendarDate(value: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && isValidDate(value) && shift(value, 0) === value;
}

/**
 * The dates a page shows for its filters. A preset needs today (`end`) to resolve; a custom range keeps the dates
 * as typed, and `valid` is empty while either is not a date or they are reversed, so charts wait for a fix.
 */
export function resolveRange(filters: Filters, end?: string, earliest?: string | null) {
  const dates =
    filters.preset === "custom"
      ? { from: filters.from, to: filters.to }
      : end
        ? range(filters.preset, end, earliest)
        : emptyDates;
  const hasStart = isCalendarDate(dates.from);
  const hasEnd = isCalendarDate(dates.to);
  const reversed = hasStart && hasEnd && dates.from > dates.to;
  const invalidStart = filters.preset === "custom" && (!hasStart || reversed);
  const invalidEnd = filters.preset === "custom" && (!hasEnd || reversed);
  return {
    dates,
    invalidStart,
    invalidEnd,
    valid: invalidStart || invalidEnd ? emptyDates : dates,
  };
}

/** The Overview's own period, kept in its URL like the other pages' filters. */
export const overviewPeriods = rangePresets.filter(([id]) =>
  ["fourWeeks", "quarter", "year"].includes(id),
);
export type OverviewPeriod = "fourWeeks" | "quarter" | "year";
const defaultOverviewPeriod: OverviewPeriod = "fourWeeks";

export function readOverviewPeriod(params: { get(name: string): string | null }): OverviewPeriod {
  const value = params.get("range");
  return overviewPeriods.some(([id]) => id === value)
    ? (value as OverviewPeriod)
    : defaultOverviewPeriod;
}

export function overviewQuery(period: OverviewPeriod) {
  return period === defaultOverviewPeriod ? "" : `?range=${period}`;
}
