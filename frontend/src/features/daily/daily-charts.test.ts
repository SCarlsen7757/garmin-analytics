import { describe, expect, it } from "vitest";
import { buildOption, type Option } from "@/components/insights/options";
import { testTheme as theme } from "@/components/insights/test-theme";
import { calorieRadar, stepsByWeekday } from "./health-charts";
import { stageRadar } from "./sleep-charts";

type Radar = {
  radius: number;
  center: string[];
  indicator: { name: string; max: number }[];
  axisName: { color: string; fontSize: number };
  axisLabel?: { show: boolean };
};
type RadarSeries = {
  lineStyle: { color: string };
  data: { value: number[] }[];
};
const radar = (option: Option) => option.radar as Radar;
const series = (option: Option) => (option.series as RadarSeries[])[0];
const tooltip = (option: Option) => (option.tooltip as { formatter: () => string }).formatter();

describe("stageRadar", () => {
  const composition = { count: 12, hours: [4, 1.5, 1.75, 0.5], shares: [51.6, 19.4, 22.6, 6.4] };

  it("draws the stages clockwise from light in the sleep colour", () => {
    const option = buildOption(stageRadar(composition).option, theme, 400);
    expect(radar(option).indicator.map((i) => i.name)).toEqual(["Light", "Awake", "REM", "Deep"]);
    expect(series(option).data[0].value).toEqual([51.6, 6.4, 22.6, 19.4]);
    expect(series(option).lineStyle.color).toBe(theme.sleep);
    expect(radar(option).axisName).toEqual({ color: theme.muted, fontSize: 13.75 });
    expect(radar(option).center).toEqual(["50%", "46%"]);
    expect(option.legend).toBeDefined();
  });

  it("shrinks to the width and lists every stage in the tooltip", () => {
    const option = (width: number) => buildOption(stageRadar(composition).option, theme, width);
    expect(radar(option(600)).radius).toBe(108);
    expect(radar(option(260)).radius).toBe(80);
    expect(tooltip(option(600))).toBe(
      "Light: 51.6% · 4h 0m\nDeep: 19.4% · 1h 30m\nREM: 22.6% · 1h 45m\nAwake: 6.4% · 0h 30m",
    );
  });

  it("has no data without nights", () => {
    expect(stageRadar({ count: 0, hours: [], shares: [] }).hasData).toBe(false);
  });
});

describe("calorieRadar", () => {
  const split = { count: 30, kcal: [600, 1500, 400], shares: [24, 60, 16] };

  it("scales to the largest share and hides the ring labels", () => {
    const option = buildOption(calorieRadar(split).option, theme, 400);
    expect(radar(option).indicator).toEqual([
      { name: "Sleep", min: 0, max: 70 },
      { name: "Activities", min: 0, max: 70 },
      { name: "Daily living", min: 0, max: 70 },
    ]);
    expect(radar(option).axisLabel).toEqual({ show: false });
    expect(series(option).lineStyle.color).toBe(theme.health);
    expect(option.legend).toBeUndefined();
    expect(tooltip(option)).toBe(
      "Sleep: 600 kcal · 24.0%\nDaily living: 1,500 kcal · 60.0%\nActivities: 400 kcal · 16.0%",
    );
  });
});

describe("stepsByWeekday", () => {
  it("draws bars in the theme's blue and counts the days", () => {
    const steps = [
      { name: "Monday", mean: 8000, count: 4 },
      { name: "Tuesday", mean: null, count: 0 },
    ];
    const chart = stepsByWeekday(steps);
    const option = buildOption(chart.option, theme, 600);
    const bars = (option.series as { itemStyle: { color: string }; data: unknown[] }[])[0];
    expect(bars.itemStyle.color).toBe(theme.blue);
    expect(bars.data).toEqual([8000, null]);
    expect(chart.subtitle).toBe("4 days");
    expect(chart.hasData).toBe(true);
  });
});
