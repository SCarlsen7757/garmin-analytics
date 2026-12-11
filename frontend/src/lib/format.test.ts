import { describe, expect, it } from "vitest";
import {
  bucketLabel,
  countLabel,
  dateAxisLabeler,
  displayLabel,
  durationLabel,
  elapsedLabel,
  newMonthLabel,
  percentageLabel,
  percentLabel,
  shortWeekdays,
  spansYears,
  timeAxisLabelTemplate,
  timeOfDay,
  valueLabel,
  weekdays,
  withUnit,
} from "./format";

describe("displayLabel", () => {
  it("formats each display kind", () => {
    expect(displayLabel(5.5, "pace")).toBe("5:30");
    expect(displayLabel(7.25, "hours")).toBe("7h 15m");
    expect(displayLabel(6.5, "clock-time")).toBe("06:30");
    // Bedtime is stored as hours after noon.
    expect(displayLabel(11.5, "clock-time-from-noon")).toBe("23:30");
    expect(displayLabel(12.25, "clock-time-from-noon")).toBe("00:15");
    expect(displayLabel(8123.4, "number", "steps")).toBe("8,123");
  });
  it("keeps one decimal for distance and weight, and a dash for missing values", () => {
    expect(valueLabel(10.26, "km")).toBe("10.3");
    expect(valueLabel(80.21, "kg")).toBe("80.2");
    expect(displayLabel(null, "pace")).toBe("—");
  });
});

describe("withUnit", () => {
  it("adds the unit only where the display kind does not show it", () => {
    expect(withUnit(10.26, "number", "km")).toBe("10.3 km");
    expect(withUnit(5.5, "pace", "min/km")).toBe("5:30 min/km");
    expect(withUnit(7.5, "hours", "h")).toBe("7h 30m");
    expect(withUnit(6.5, "clock-time", "h")).toBe("06:30");
    expect(withUnit(11.5, "clock-time-from-noon", "h")).toBe("23:30");
  });
  it("adds nothing to a unitless or missing value", () => {
    expect(withUnit(42, "number")).toBe("42");
    expect(withUnit(null, "number", "km")).toBe("—");
  });
});

describe("durations and times", () => {
  it("formats stopwatch and elapsed durations", () => {
    expect(durationLabel(410)).toBe("6:50");
    expect(durationLabel(3725)).toBe("1:02:05");
    expect(elapsedLabel(4.21)).toBe("4.2s");
    expect(elapsedLabel(185)).toBe("3m 5s");
    expect(elapsedLabel(4320)).toBe("1h 12m");
  });
  it("shows the time of day in the configured zone", () => {
    expect(timeOfDay("2026-10-25T08:00:00Z", "Europe/Copenhagen")).toBe("09:00");
    expect(timeOfDay("2026-10-25T08:00:00Z", "America/New_York")).toBe("04:00");
  });
  it("starts weeks on Monday", () => {
    expect(weekdays[0]).toBe("Monday");
    expect(shortWeekdays).toEqual(["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]);
  });
});

describe("date axis labels", () => {
  const year = ["2025-01-01", "2026-01-01"];
  const longer = ["2025-01-01", "2026-01-03"];
  it("treats a year or less as one span and anything longer as several years", () => {
    expect(spansYears(["2025-03-01", "2025-03-28"])).toBe(false);
    expect(spansYears(year)).toBe(false);
    expect(spansYears(longer)).toBe(true);
    expect(spansYears(["2016-06-06", "2021-01-04", "2026-12-07"])).toBe(true);
    expect(spansYears(["2016-06-06", "1 km", "2026-12-07"])).toBe(false);
    expect(spansYears([])).toBe(false);
  });
  it("keeps month-day labels on time axes up to a year and names years beyond", () => {
    expect(timeAxisLabelTemplate(["2025-03-01", "2025-03-28"])).toBe("{MM}-{dd}");
    expect(timeAxisLabelTemplate(year)).toBe("{MM}-{dd}");
    expect(timeAxisLabelTemplate(["2016-06-06", "2026-12-07"])).toEqual({
      year: "{yyyy}",
      month: "{MMM}",
      day: "{MM}-{dd}",
    });
  });
  it("keeps month-day labels on short category axes", () => {
    const label = dateAxisLabeler(["2025-03-03", "2025-03-10", "2025-03-17"]);
    expect(label("2025-03-10")).toBe("03-10");
  });
  it("adds the year to every label on long category axes", () => {
    const weekly = dateAxisLabeler(["2016-06-06", "2016-06-13", "2026-12-07"]);
    expect(weekly("2016-06-13")).toBe("13 Jun 2016");
    const monthly = dateAxisLabeler(["2016-06-01", "2016-07-01", "2026-12-01"]);
    expect(monthly("2016-07-01")).toBe("Jul 2016");
  });
  it("passes labels that are not dates through", () => {
    const label = dateAxisLabeler(["1 km", "2 km"]);
    expect(label("1 km")).toBe("1 km");
    expect(label("Lap 10-2")).toBe("Lap 10-2");
  });
});

describe("percentLabel", () => {
  it("rounds down so unfinished work never reads 100%", () => {
    expect(percentLabel(0)).toBe("0%");
    expect(percentLabel(0.426)).toBe("42%");
    expect(percentLabel(0.999)).toBe("99%");
    expect(percentLabel(1)).toBe("100%");
    expect(percentLabel(1.2)).toBe("100%");
  });
});

describe("percentageLabel", () => {
  it("keeps one decimal of a percentage", () => {
    expect(percentageLabel(42.46)).toBe("42.5%");
    expect(percentageLabel(0)).toBe("0.0%");
    expect(percentageLabel(100)).toBe("100.0%");
  });
});

describe("countLabel", () => {
  it("uses the singular for one only", () => {
    expect(countLabel(1, "run")).toBe("1 run");
    expect(countLabel(2, "run")).toBe("2 runs");
    expect(countLabel(0, "week")).toBe("0 weeks");
    expect(countLabel(3, "activity", "activities")).toBe("3 activities");
    expect(countLabel(1, "activity", "activities")).toBe("1 activity");
    expect(countLabel(1, "paired night")).toBe("1 paired night");
  });

  it("groups thousands like other numbers", () => {
    expect(countLabel(1204, "night")).toBe("1,204 nights");
  });
});

describe("bucketLabel", () => {
  it("names how often each grouping occurs", () => {
    expect(bucketLabel("day")).toBe("Daily");
    expect(bucketLabel("week")).toBe("Weekly");
    expect(bucketLabel("month")).toBe("Monthly");
  });
});

describe("newMonthLabel", () => {
  it("names the month only where it changes", () => {
    expect(newMonthLabel("2026-03-02", "2026-02-23")).toBe("Mar");
    expect(newMonthLabel("2026-03-09", "2026-03-02")).toBe("");
    expect(newMonthLabel("2027-01-04", "2026-12-28")).toBe("Jan");
  });
});
