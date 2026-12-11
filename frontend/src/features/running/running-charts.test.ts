import { describe, expect, it } from "vitest";
import { buildOption, type Option } from "@/components/insights/options";
import { testTheme as theme } from "@/components/insights/test-theme";
import { rhythmChart, startTimeChart } from "./running-charts";

type Radar = {
  radius: number;
  indicator: { name: string; max: number }[];
  axisName: { lineHeight?: number };
  axisNameGap: number;
};
const radar = (option: Option) => option.radar as Radar;
const series = (option: Option) =>
  option.series as { name: string; lineStyle: { color: string; type?: string } }[];
const tooltip = (option: Option) => (option.tooltip as { formatter: () => string }).formatter();

const day = (name: string, runs: number, hours: number, share: number) => ({
  name,
  runs,
  seconds: hours * 3600,
  share,
});

describe("rhythmChart", () => {
  const week = [
    day("Monday", 1, 1, 25),
    day("Tuesday", 0, 0, 0),
    day("Wednesday", 2, 1.5, 37.5),
    day("Thursday", 0, 0, 0),
    day("Friday", 0, 0, 0),
    day("Saturday", 1, 1.5, 37.5),
    day("Sunday", 0, 0, 0),
  ];

  it("lays the week clockwise from Monday on one outer scale", () => {
    const option = buildOption(rhythmChart(week).option, theme, 400);
    expect(radar(option).indicator.map((i) => i.name)).toEqual([
      "Mon",
      "Sun",
      "Sat",
      "Fri",
      "Thu",
      "Wed",
      "Tue",
    ]);
    expect(radar(option).indicator.every((i) => i.max === 50)).toBe(true);
    expect(radar(option).axisName.lineHeight).toBe(20);
    expect(radar(option).axisNameGap).toBe(9);
    expect(radar(option).radius).toBe(110);
  });

  it("draws running time and run count in the theme's colours", () => {
    const option = buildOption(rhythmChart(week).option, theme, 400);
    expect(series(option).map((s) => [s.name, s.lineStyle.color, s.lineStyle.type])).toEqual([
      ["Running time", theme.primary, "solid"],
      ["Run count", theme.blue, "dashed"],
    ]);
    expect(option.legend).toMatchObject({ data: ["Running time", "Run count"] });
  });

  it("counts runs in the tooltip and subtitle", () => {
    const chart = rhythmChart(week);
    expect(chart.subtitle).toBe("4 runs");
    const lines = tooltip(buildOption(chart.option, theme, 400)).split("\n");
    expect(lines.slice(0, 2)).toEqual(["Monday: time 25.0%, runs 25.0%", "1h 0m · 1 run"]);
    expect(lines.slice(4, 6)).toEqual(["Wednesday: time 37.5%, runs 50.0%", "1h 30m · 2 runs"]);
  });

  it("has no data without runs", () => {
    const chart = rhythmChart(week.map((d) => ({ ...d, runs: 0 })));
    expect(chart.hasData).toBe(false);
    expect(buildOption(chart.option, theme, 400)).toEqual({});
  });
});

describe("startTimeChart", () => {
  it("lists the start windows with their counts", () => {
    const windows = [
      { name: "04–08", count: 1, share: 25 },
      { name: "08–12", count: 3, share: 75 },
    ];
    const option = buildOption(startTimeChart(windows, "UTC").option, theme, 400);
    expect(radar(option).radius).toBe(116);
    expect(series(option)[0].lineStyle.color).toBe(theme.warn);
    expect(tooltip(option)).toBe("04–08: 1 run · 25.0%\n08–12: 3 runs · 75.0%");
  });
});
