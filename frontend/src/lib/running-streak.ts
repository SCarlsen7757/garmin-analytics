import { shift } from "./dates";

export function weekStart(date: string) {
  return shift(date, -((new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7));
}

export function runningStreak(points: { date: string; value?: number | null }[], end: string) {
  const current = weekStart(end);
  const weeks = new Map(points.filter((p) => p.date <= current).map((p) => [p.date, p.value]));
  // The current week is still open, so only completed weeks can break a streak.
  let cursor = (weeks.get(current) ?? 0) > 0 ? current : shift(current, -7);
  let streak = 0;
  while ((weeks.get(cursor) ?? 0) > 0) {
    streak++;
    cursor = shift(cursor, -7);
  }
  return streak;
}
