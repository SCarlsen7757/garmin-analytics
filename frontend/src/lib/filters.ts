import type { Bucket } from "@/lib/api";

export const rangePresets = [
  ["week", "This week"],
  ["lastWeek", "Last week"],
  ["fourWeeks", "Last 4 weeks"],
  ["quarter", "Last 3 months"],
  ["year", "Last year"],
  ["all", "All history"],
  ["custom", "Custom range"],
] as const;
const buckets: readonly string[] = ["day", "week", "month"];
const defaultPreset = "quarter";

/** The date filters a page keeps in its URL: a range preset, the dates of a custom range, and the grouping. */
export type Filters = { preset: string; from: string; to: string; bucket: Bucket };

export function readFilters(
  params: { get(name: string): string | null },
  defaultBucket: Bucket,
): Filters {
  const range = params.get("range");
  const preset = rangePresets.some(([id]) => id === range) ? range! : defaultPreset;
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
