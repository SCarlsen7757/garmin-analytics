// A partial stack would understate the total, so hide incomplete buckets in each period.
export function completeStacks<
  T extends {
    comparison?: boolean;
    points: { date: string; value?: number | null }[];
  },
>(series: T[]): T[] {
  return series.map((s) => ({
    ...s,
    points: s.points.map((p, index) => ({
      ...p,
      value: series.some(
        (other) =>
          !!other.comparison === !!s.comparison &&
          (other.points[index]?.value == null || !Number.isFinite(other.points[index]?.value)),
      )
        ? null
        : p.value,
    })),
  }));
}

// Return only bounded gaps. Nulls remain null in the original measurements.
export function gapSegments(values: (number | null | undefined)[]) {
  const segments: { from: number; to: number; data: (number | null)[] }[] = [];
  let previous = -1;
  values.forEach((value, index) => {
    if (value == null || !Number.isFinite(value)) return;
    if (previous >= 0 && index - previous > 1) {
      const data: (number | null)[] = Array(values.length).fill(null);
      data[previous] = values[previous]!;
      data[index] = value;
      segments.push({ from: previous, to: index, data });
    }
    previous = index;
  });
  return segments;
}

const metricColors: Record<string, string> = {
  sleep: "--sleep",
  sleepScore: "--chart-blue",
  bedtime: "--sleep",
  wakeTime: "--warn",
  deep: "--chart-deep-sleep",
  rem: "--chart-rem-sleep",
  light: "--chart-blue",
  awake: "--warn",
  distance: "--primary",
  runs: "--chart-blue",
  duration: "--primary",
  longest: "--primary",
  elevation: "--warn",
  pace: "--primary",
  runHr: "--health",
  restingHr: "--health",
  hrv: "--chart-blue",
  stress: "--warn",
  bodyBattery: "--primary",
  steps: "--primary",
  weight: "--chart-blue",
  heartRate: "--health",
  elevationM: "--warn",
  cadence: "--chart-blue",
};

export function metricColor(id: string, cssColor: (token: string) => string) {
  return cssColor(Object.hasOwn(metricColors, id) ? metricColors[id] : "--primary");
}

export function barSpacing(plotWidth: number, categories: number, groups: number) {
  const band = Math.max(0, plotWidth) / Math.max(1, categories);
  const categoryGap = Math.min(20, band * 0.18);
  const groupWidth = Math.max(1, (band - categoryGap) / Math.max(1, groups));
  return { barCategoryGap: categoryGap, barGap: Math.min(0.08, 4 / groupWidth) };
}
