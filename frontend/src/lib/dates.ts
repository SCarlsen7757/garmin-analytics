export function today(timeZone?: string) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}
// Calendar dates ("2026-03-14") are read as noon UTC, so no zone or daylight-saving change moves them to
// another day. This is the only place that turns one into a Date.
const dayMs = 86_400_000;
function noonUtc(date: string) {
  return new Date(`${date.slice(0, 10)}T12:00:00Z`);
}
export function isValidDate(date: string) {
  return Number.isFinite(noonUtc(date).getTime());
}
export function shift(date: string, days: number) {
  const d = noonUtc(date);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
// Monday is 0 and Sunday 6.
export function mondayIndex(date: string) {
  return (noonUtc(date).getUTCDay() + 6) % 7;
}
// The Monday that starts the date's week.
export function weekStart(date: string) {
  return shift(date, -mondayIndex(date));
}
// Whole days from one date to another, negative when `to` comes first.
export function daysBetween(from: string, to: string) {
  return Math.round((noonUtc(to).getTime() - noonUtc(from).getTime()) / dayMs);
}
export function range(preset: string, end: string, earliest?: string | null) {
  const weekday = mondayIndex(end);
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
// "Mar", or "Mar 2026" with the year.
export function monthLabel(date: string, withYear = false) {
  return noonUtc(date).toLocaleDateString("en-GB", {
    month: "short",
    ...(withYear ? { year: "numeric" } : {}),
    timeZone: "UTC",
  });
}
export function dateLabel(d: string) {
  return noonUtc(d).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}
