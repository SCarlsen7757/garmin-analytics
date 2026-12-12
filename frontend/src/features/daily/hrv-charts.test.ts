import { describe, expect, it } from "vitest";
import type { Schema } from "@/lib/api";
import { buildOption, type Option } from "@/components/insights/options";
import { testTheme as theme } from "@/components/insights/test-theme";
import { hrvAfterRun, hrvBalance, hrvSpread } from "./hrv-charts";

type Series = { type: string; name: string; data: unknown[][] };
const series = (option: Option) => option.series as Series[];
const box = { lowerWhisker: 40, q1: 46, median: 50, q3: 55, upperWhisker: 60 };
const empty = { eligible: 0, below: 0, within: 0, above: 0 };
const insights = (patch: Partial<Schema<"HrvInsights">>): Schema<"HrvInsights"> => ({
  spreadBucket: null,
  spread: [],
  status: [],
  band: empty,
  afterRun: [],
  ...patch,
});

describe("hrvSpread", () => {
  it("draws a box only for groups that have one and every night as a dot", () => {
    const hrv = insights({
      spreadBucket: "week",
      spread: [
        { from: "2026-10-07", to: "2026-10-11", nights: 5, box },
        { from: "2026-10-12", to: "2026-10-18", nights: 1, box: null },
      ],
    });
    const nights = ["07", "08", "09", "10", "11", "14"].map((d, i) => ({
      date: `2026-10-${d}`,
      value: 45 + i,
    }));
    const chart = hrvSpread(
      hrv,
      [...nights, { date: "2026-10-15", value: null }],
      "2026-10-01",
      320,
    );
    expect(chart.subtitle).toBe("6 nights · grouped by week · from 7 Oct 2026");
    const [boxes, dots] = series(buildOption(chart.option, theme, 600));
    expect(boxes.data).toEqual([[0.5, 40, 46, 50, 55, 60]]);
    expect(dots.data).toHaveLength(6);
    // Each dot stays inside its own lane.
    for (const [x] of dots.data as number[][])
      expect(Math.abs(x - Math.floor(x) - 0.5)).toBeLessThanOrEqual(0.45);
  });
});

describe("hrvAfterRun", () => {
  it("keeps both lanes in order and draws the zero line", () => {
    const chart = hrvAfterRun(
      [
        { context: "no-run", nights: 2, box: null, points: [{ date: "2026-10-02", deltaMs: 3 }] },
        {
          context: "after-run",
          nights: 1,
          box: null,
          points: [{ date: "2026-10-03", deltaMs: -6 }],
        },
      ],
      280,
    );
    expect(chart.subtitle).toBe("1 after a run · 2 without · vs prior 28-day median");
    const option = buildOption(chart.option, theme, 500);
    const [, dots] = series(option) as (Series & { markLine?: { data: unknown[] } })[];
    expect(dots.data.map((d) => [Math.floor(d[0] as number), d[1]])).toEqual([
      [0, -6],
      [1, 3],
    ]);
    expect(dots.markLine?.data).toEqual([{ yAxis: 0 }]);
  });
});

describe("hrvBalance", () => {
  it("breaks the range ribbon where Garmin had no baseline and counts days below it", () => {
    const hrv = insights({
      status: [
        {
          date: "2026-10-02",
          weeklyAvgMs: 48,
          balancedLowMs: null,
          balancedHighMs: null,
          status: null,
        },
        {
          date: "2026-10-03",
          weeklyAvgMs: 44,
          balancedLowMs: 45,
          balancedHighMs: 60,
          status: "unbalanced",
        },
      ],
      band: { eligible: 1, below: 1, within: 0, above: 0 },
    });
    const chart = hrvBalance(hrv, "2026-10-01", "2026-10-04");
    expect(chart.subtitle).toBe("Below range on 1 of 1 day");
    const [low, range, average] = series(buildOption(chart.option, theme, 500));
    // The axis starts at Garmin's first status, not the period start.
    expect(low.data).toEqual([
      ["2026-10-02", null],
      ["2026-10-03", 45],
      ["2026-10-04", null],
    ]);
    expect(range.data).toEqual([
      ["2026-10-02", null],
      ["2026-10-03", 15],
      ["2026-10-04", null],
    ]);
    expect(average.data).toEqual([
      ["2026-10-02", 48],
      ["2026-10-03", 44],
      ["2026-10-04", null],
    ]);
    expect(hrvBalance(insights({}), "2026-10-01", "2026-10-04").subtitle).toBe(
      "No Garmin baseline in this period",
    );
  });
});
