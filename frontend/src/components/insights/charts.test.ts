import { describe, expect, it } from "vitest";
import { histogram, scatter } from "./charts";
import { buildOption, clockwise, radarSetup, withIds, type Option } from "./options";
import { testTheme as theme } from "./test-theme";

type Series = {
  type: string;
  data: unknown[];
  itemStyle: { color: string };
  tooltip: { formatter: (params: unknown) => string };
};
type Axis = {
  name: string;
  inverse?: boolean;
  data?: string[];
  nameTextStyle: { color: string; fontSize: number };
  axisLabel: { color: string; fontSize: number; formatter?: (v: number) => string };
};
const series = (option: Option) => (option.series as Series[])[0];
const axis = (option: Option, which: "xAxis" | "yAxis") => option[which] as Axis;

describe("scatter", () => {
  const points = [
    { date: "2026-03-14", x: 5.5, y: 150 },
    { date: "2026-03-15", x: 6, y: 142, name: "Easy run" },
  ];
  const chart = scatter(points, "min/km", "bpm", "primary", {
    xFormat: (v) => `${v} pace`,
    inverseY: true,
  });

  it("draws in the theme it is given", () => {
    const option = buildOption(chart.option, theme, 600);
    expect(series(option).itemStyle.color).toBe(theme.primary);
    expect(axis(option, "xAxis").nameTextStyle).toEqual({ color: theme.muted, fontSize: 12.5 });
    expect(axis(option, "yAxis").inverse).toBe(true);
    expect(series(option).data).toEqual([
      [5.5, 150, "2026-03-14", ""],
      [6, 142, "2026-03-15", "Easy run"],
    ]);
  });

  it("is rebuilt on a theme change without being called again", () => {
    const dark = { ...theme, primary: "#00ff00" };
    expect(series(buildOption(chart.option, dark, 600)).itemStyle.color).toBe("#00ff00");
  });

  it("names a point's run, date and both values in its tooltip", () => {
    const option = buildOption(chart.option, theme, 600);
    expect(series(option).tooltip.formatter({ value: [6, 142, "2026-03-15", "Easy run"] })).toBe(
      "Easy run\n15 Mar 2026\n6 pace min/km\n142 bpm",
    );
  });

  it("describes and tabulates the observations", () => {
    expect(chart.hasData).toBe(true);
    expect(chart.summary).toBe(
      "2 observations with both readings. Each dot compares min/km with bpm.",
    );
    expect(chart.tables[0].rows[1]).toEqual({
      date: "2026-03-15",
      label: "15 Mar 2026 · Easy run",
      values: [6, 142],
    });
    expect(scatter([], "x", "y", "blue").hasData).toBe(false);
    expect(scatter(points.slice(0, 1), "x", "y", "blue").summary).toMatch(/^1 observation with /);
  });
});

describe("histogram", () => {
  const bins = [
    { from: 6, to: 7, count: 2 },
    { from: 7, to: 8, count: 5 },
  ];
  const readings = [{ date: "2026-03-14", value: 7.25 }];
  const chart = histogram(bins, readings, "h", "hours", "night", "sleep");

  it("labels each bin with its range and colours the bars", () => {
    const option = buildOption(chart.option, theme, 600);
    expect(axis(option, "xAxis").data).toEqual(["6–7", "7–8"]);
    expect(axis(option, "yAxis").name).toBe("nights");
    expect(series(option).itemStyle.color).toBe(theme.sleep);
    expect(series(option).data).toEqual([2, 5]);
    expect(series(option).tooltip.formatter({ dataIndex: 1, value: 5 })).toBe(
      "7 ≤ h < 8\n5 nights",
    );
  });

  it("formats readings by display kind and sums the counts", () => {
    expect(chart.summary).toBe("7 nights with readings across 2 value ranges.");
    expect(chart.tables[0].rows).toEqual([
      { label: "6–7", values: [2] },
      { label: "7–8", values: [5] },
    ]);
    const paces = histogram([{ from: 5, to: 5.5, count: 1 }], [], "min/km", "pace", "run", "blue");
    expect(axis(buildOption(paces.option, theme, 600), "xAxis").data).toEqual(["5:00–5:30"]);
    expect(histogram([], [], "h", "hours", "night", "sleep").hasData).toBe(false);
  });

  it("counts a single reading or range in the singular", () => {
    const one = histogram([{ from: 5, to: 5.5, count: 1 }], [], "min/km", "pace", "run", "blue");
    expect(one.summary).toBe("1 run with readings across 1 value range.");
    expect(
      series(buildOption(one.option, theme, 600)).tooltip.formatter({ dataIndex: 0, value: 1 }),
    ).toBe("5:00 ≤ min/km < 5:30\n1 run");
    expect(axis(buildOption(one.option, theme, 600), "yAxis").name).toBe("runs");
  });
});

describe("radar setup", () => {
  it("keeps the first indicator on top and the rest clockwise", () => {
    expect(clockwise([0, 1, 2, 3])).toEqual([0, 3, 2, 1]);
    expect(clockwise([0, 1, 2])).toEqual([0, 2, 1]);
  });

  it("fits the radar to the width and lists the tooltip lines", () => {
    const setup = (width: number) =>
      radarSetup(theme, width, {
        indicator: [{ name: "A", min: 0, max: 100 }],
        tooltip: () => ["A: 1", "B: 2"],
        centerY: "46%",
        maxRadius: 108,
        padding: 100,
      });
    const radar = (width: number) => setup(width).radar as { radius: number; center: string[] };
    expect(radar(600).radius).toBe(108);
    expect(radar(300).radius).toBe(100);
    expect(radar(300).center).toEqual(["50%", "46%"]);
    expect((setup(600).tooltip as { formatter: () => string }).formatter()).toBe("A: 1\nB: 2");
    expect(setup(600).legend).toBeUndefined();
  });
});

describe("withIds", () => {
  it("names axes and series by position", () => {
    expect(withIds({ xAxis: {}, series: [{}, {}] })).toEqual({
      xAxis: { id: "x-0" },
      yAxis: undefined,
      series: [{ id: "series-0" }, { id: "series-1" }],
    });
  });
});
