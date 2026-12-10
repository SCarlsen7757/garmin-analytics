import type { DisplayKind } from "./api";
export function today(timeZone?: string) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}
export function shift(date: string, days: number) {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
export function range(preset: string, end: string, earliest?: string | null) {
  const weekday = (new Date(`${end}T12:00:00Z`).getUTCDay() + 6) % 7;
  if (preset === "week") return { from: shift(end, -weekday), to: end };
  if (preset === "lastWeek")
    return { from: shift(end, -weekday - 7), to: shift(end, -weekday - 1) };
  return {
    from:
      preset === "all"
        ? (earliest ?? "2000-01-01")
        : shift(end, preset === "year" ? -364 : preset === "quarter" ? -89 : -27),
    to: end,
  };
}
export function dateLabel(d: string) {
  return new Date(`${d.slice(0, 10)}T12:00:00Z`).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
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
  return value.toLocaleString("en-GB", {
    maximumFractionDigits: unit === "km" || unit === "kg" ? 1 : 0,
  });
}
// A plain number in the given unit.
export function valueLabel(value: number | null | undefined, unit: string) {
  return displayLabel(value, "number", unit);
}
// Durations, paces and times of day carry their unit in the value itself.
export const showsUnit = (display: DisplayKind) => display === "number" || display === "pace";
// Stopwatch-style duration: "6:50" under an hour, "1:02:05" from an hour up.
export function durationLabel(seconds: number | null | undefined) {
  if (seconds == null) return "—";
  const total = Math.round(seconds);
  const pad = (n: number) => String(n).padStart(2, "0");
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  return h ? `${h}:${pad(m)}:${pad(total % 60)}` : `${m}:${pad(total % 60)}`;
}
