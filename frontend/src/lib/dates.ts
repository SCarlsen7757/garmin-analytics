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
// The Monday that starts the date's week.
export function weekStart(date: string) {
  return shift(date, -((new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7));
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
