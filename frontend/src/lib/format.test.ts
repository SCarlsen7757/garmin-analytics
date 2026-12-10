import { describe, expect, it } from "vitest";
import {
  displayLabel,
  durationLabel,
  elapsedLabel,
  shortWeekdays,
  timeOfDay,
  valueLabel,
  weekdays,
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
