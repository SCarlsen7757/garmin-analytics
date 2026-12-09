import { shift } from "./dates";

export type Reading = { date: string; value?: number | null };
export type Pair = { date: string; x: number; y: number; name?: string };

export function stressBeforeSleep(stress: Reading[], awake: Reading[]) {
  const following = new Map(awake.map((p) => [p.date, p.value]));
  return stress.flatMap((p) => {
    if (
      p.value == null ||
      !Number.isFinite(p.value) ||
      p.value < 0 ||
      p.value > 100 ||
      !Number.isFinite(new Date(`${p.date}T12:00:00Z`).getTime())
    )
      return [];
    const sleepDate = shift(p.date, 1);
    const hours = following.get(sleepDate);
    if (hours == null || !Number.isFinite(hours) || hours < 0) return [];
    return [{ date: p.date, sleepDate, x: p.value, y: hours * 60 }];
  });
}

export function sleepComposition(stages: Reading[][]) {
  const maps = stages.map((points) => new Map(points.map((p) => [p.date, p.value])));
  const nights = (stages[0] ?? []).flatMap((point) => {
    const values = maps.map((map) => map.get(point.date));
    if (values.some((v) => v == null || !Number.isFinite(v) || v < 0)) return [];
    const hours = values as number[];
    const total = hours.reduce((sum, value) => sum + value, 0);
    return total > 0 ? [{ hours, shares: hours.map((v) => (v / total) * 100) }] : [];
  });
  return {
    count: nights.length,
    hours: stages.map(
      (_, i) => nights.reduce((sum, night) => sum + night.hours[i], 0) / (nights.length || 1),
    ),
    shares: stages.map(
      (_, i) => nights.reduce((sum, night) => sum + night.shares[i], 0) / (nights.length || 1),
    ),
  };
}

export function weeklyHealth(stress: Reading[], battery: Reading[]) {
  const days = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"].map(
    (name) => ({ name, count: 0, stress: 0, battery: 0 }),
  );
  for (const pair of pairReadings(stress, battery)) {
    const weekday = new Date(`${pair.date}T12:00:00Z`).getUTCDay();
    if (!Number.isFinite(weekday) || pair.x < 0 || pair.x > 100 || pair.y < 0 || pair.y > 100)
      continue;
    const day = days[(weekday + 6) % 7];
    day.count++;
    day.stress += pair.x;
    day.battery += pair.y;
  }
  return days
    .filter((day) => day.count > 0)
    .map((day) => ({
      ...day,
      stress: day.stress / day.count,
      battery: day.battery / day.count,
    }));
}

// Trailing mean over the last `window` readings, and it needs `minimum` real readings so a lone value
// after a long gap does not pose as a trend. Missing readings stay out of the mean, never zeroes.
export function rollingMean(points: Reading[], window = 7, minimum = 3): Reading[] {
  return points.map((point, index) => {
    const values = points
      .slice(Math.max(0, index - window + 1), index + 1)
      .map((p) => p.value)
      .filter((v): v is number => v != null && Number.isFinite(v));
    return {
      date: point.date,
      value:
        values.length >= minimum ? values.reduce((sum, v) => sum + v, 0) / values.length : null,
    };
  });
}

// Pair a reading with the second metric on the following day (e.g. today's stress, tomorrow's recovery).
export function pairNextDay(first: Reading[], second: Reading[]) {
  const following = new Map(second.map((p) => [p.date, p.value]));
  return first.flatMap((p) => {
    const nextDate = shift(p.date, 1);
    const y = following.get(nextDate);
    return p.value != null && y != null && Number.isFinite(p.value) && Number.isFinite(y)
      ? [{ date: p.date, nextDate, x: p.value, y }]
      : [];
  });
}

export function weekdayAverage(readings: Reading[]) {
  const days = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((name) => ({
    name,
    count: 0,
    total: 0,
  }));
  for (const p of readings) {
    if (p.value == null || !Number.isFinite(p.value) || p.value < 0) continue;
    const weekday = new Date(`${p.date}T12:00:00Z`).getUTCDay();
    if (!Number.isFinite(weekday)) continue;
    const day = days[(weekday + 6) % 7];
    day.count++;
    day.total += p.value;
  }
  return days.map((day) => ({
    name: day.name,
    count: day.count,
    mean: day.count ? day.total / day.count : null,
  }));
}

// Where a day's calories go. Garmin does not report burn by period, so sleep is estimated as the
// resting (BMR) burn for the hours slept. Activities are recorded runs (a day with none burns 0 there),
// everything else is daily living: resting burn while awake plus everyday movement.
export function calorieSplit(
  total: Reading[],
  resting: Reading[],
  sleep: Reading[],
  runs: Reading[],
) {
  const lookup = (points: Reading[]) => new Map(points.map((p) => [p.date, p.value]));
  const restingBy = lookup(resting),
    sleepBy = lookup(sleep),
    runsBy = lookup(runs);
  const valid = (v: number | null | undefined): v is number =>
    v != null && Number.isFinite(v) && v >= 0;
  const days = total.flatMap((p) => {
    const bmr = restingBy.get(p.date),
      hours = sleepBy.get(p.date);
    if (!valid(p.value) || p.value <= 0 || !valid(bmr) || !valid(hours) || hours > 24) return [];
    const asleep = bmr * (hours / 24);
    const run = Math.min(runsBy.get(p.date) ?? 0, p.value - asleep);
    const activities = valid(run) ? run : 0;
    return [[asleep, Math.max(0, p.value - asleep - activities), activities]];
  });
  const kcal = [0, 1, 2].map(
    (i) => days.reduce((sum, day) => sum + day[i], 0) / (days.length || 1),
  );
  const sum = kcal.reduce((a, b) => a + b, 0);
  return {
    count: days.length,
    kcal,
    shares: kcal.map((v) => (sum ? (v / sum) * 100 : 0)),
  };
}

export function runStartWindows(runs: { startedAt: string }[], timeZone: string) {
  const hour = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    hour: "2-digit",
    hourCycle: "h23",
  });
  const windows = ["00–04", "04–08", "08–12", "12–16", "16–20", "20–24"].map((name) => ({
    name,
    count: 0,
    share: 0,
  }));
  for (const run of runs) {
    const date = new Date(run.startedAt);
    if (!Number.isFinite(date.getTime())) continue;
    windows[Math.floor(Number(hour.format(date)) / 4)].count++;
  }
  const total = windows.reduce((sum, window) => sum + window.count, 0);
  return windows.map((window) => ({ ...window, share: total ? (window.count / total) * 100 : 0 }));
}

export function weeklyRhythm(runs: { date: string; durationSeconds: number }[]) {
  const days = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"].map(
    (name) => ({ name, seconds: 0, runs: 0, share: 0 }),
  );
  for (const run of runs) {
    // Garmin's activity date is already local, so don't shift it through the browser timezone.
    const weekday = new Date(`${run.date}T12:00:00Z`).getUTCDay();
    if (
      !Number.isFinite(weekday) ||
      !Number.isFinite(run.durationSeconds) ||
      run.durationSeconds <= 0
    )
      continue;
    const day = days[(weekday + 6) % 7];
    day.seconds += run.durationSeconds;
    day.runs++;
  }
  const total = days.reduce((sum, day) => sum + day.seconds, 0);
  return days.map((day) => ({ ...day, share: total ? (day.seconds / total) * 100 : 0 }));
}

// Use recorded ascent per kilometre so longer runs are not automatically hillier.
export function runPacePairs(
  runs: {
    date: string;
    name: string;
    distanceKm: number;
    pace?: number | null;
    elevationM?: number | null;
  }[],
  measure: "distance" | "climbing",
): Pair[] {
  return runs.flatMap((run) => {
    if (
      !Number.isFinite(run.distanceKm) ||
      run.distanceKm <= 0 ||
      run.pace == null ||
      !Number.isFinite(run.pace) ||
      run.pace <= 0
    )
      return [];
    if (
      measure === "climbing" &&
      (run.elevationM == null || !Number.isFinite(run.elevationM) || run.elevationM < 0)
    )
      return [];
    return [
      {
        date: run.date,
        name: run.name,
        x: measure === "distance" ? run.distanceKm : run.elevationM! / run.distanceKm,
        y: run.pace,
      },
    ];
  });
}

// Pack in screen space, retaining the original distance and input order.
export function beeswarmOffsets(
  values: number[],
  width: number,
  maxDistance: number,
  spacing = 10,
) {
  const offsets = Array<number>(values.length).fill(NaN);
  const sorted = values
    .map((distance, index) => ({ distance, index }))
    .filter((p) => Number.isFinite(p.distance) && p.distance > 0)
    .sort((a, b) => a.distance - b.distance || a.index - b.index);
  let neighbors: { x: number; row: number }[] = [];
  for (const point of sorted) {
    const x = (point.distance / maxDistance) * Math.max(1, width);
    neighbors = neighbors.filter((p) => x - p.x < spacing);
    const occupied = new Set(neighbors.map((p) => p.row));
    let row = 0,
      step = 0;
    while (occupied.has(row)) {
      step++;
      row = (step % 2 ? 1 : -1) * Math.ceil(step / 2);
    }
    offsets[point.index] = row * spacing;
    neighbors.push({ x, row });
  }
  return offsets;
}

export function pairReadings(first: Reading[], second: Reading[]): Pair[] {
  const other = new Map(second.map((p) => [p.date, p.value]));
  return first.flatMap((p) => {
    const y = other.get(p.date);
    return p.value != null && y != null && Number.isFinite(p.value) && Number.isFinite(y)
      ? [{ date: p.date, x: p.value, y }]
      : [];
  });
}

export function sleepWindows(bedtime: Reading[], wake: Reading[]) {
  return pairReadings(bedtime, wake).flatMap((p) => {
    if (p.x < 0 || p.x >= 24 || p.y < 0 || p.y >= 24) return [];
    const start = p.x + 12;
    const end = p.y + Math.ceil((start - p.y) / 24) * 24;
    return end > start && end - start <= 24 ? [{ date: p.date, start, end }] : [];
  });
}

// Both periods use identical bin edges. Missing readings never become zeroes.
export function distribution(
  current: (number | null | undefined)[],
  previous: (number | null | undefined)[],
  minimumWidth = 0,
) {
  const clean = (values: (number | null | undefined)[]) =>
    values.filter((v): v is number => v != null && Number.isFinite(v));
  const groups = [clean(current), clean(previous)];
  const all = groups.flat();
  if (!all.length) return [];
  const min = Math.min(...all),
    max = Math.max(...all);
  const raw = Math.max(
    minimumWidth,
    (max - min) / Math.min(10, Math.max(1, Math.ceil(Math.sqrt(all.length)))),
  );
  const power = 10 ** Math.floor(Math.log10(raw || 1));
  const width = [1, 2, 5, 10].map((n) => n * power).find((n) => n >= raw) ?? power * 10;
  const start = Math.floor(min / width) * width;
  const bins = Array.from({ length: Math.floor((max - start) / width + 1e-9) + 1 }, (_, i) => ({
    from: start + i * width,
    to: start + (i + 1) * width,
    current: 0,
    previous: 0,
  }));
  groups.forEach((values, group) =>
    values.forEach((value) => {
      const index = Math.min(bins.length - 1, Math.floor((value - start) / width + 1e-9));
      bins[index][group === 0 ? "current" : "previous"]++;
    }),
  );
  return bins;
}

export function comparisonDates(from: string, to: string, comparison: string) {
  if (comparison === "none") return null;
  if (comparison === "year") {
    const priorYear = (date: string) => {
      const d = new Date(date + "T12:00:00Z");
      const month = d.getUTCMonth();
      d.setUTCFullYear(d.getUTCFullYear() - 1);
      if (d.getUTCMonth() !== month) d.setUTCDate(0);
      return d.toISOString().slice(0, 10);
    };
    return { from: priorYear(from), to: priorYear(to) };
  }
  const days =
    (new Date(to + "T12:00:00Z").getTime() - new Date(from + "T12:00:00Z").getTime()) / 86400000 +
    1;
  return { from: shift(from, -days), to: shift(from, -1) };
}
