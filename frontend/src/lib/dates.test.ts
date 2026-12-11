import { describe, expect, it } from "vitest";
import {
  dateLabel,
  daysBetween,
  isValidDate,
  mondayIndex,
  monthLabel,
  range,
  shift,
  weekStart,
} from "./dates";

describe("calendar dates", () => {
  it("shifts across month ends and daylight-saving changes without losing a day", () => {
    expect(shift("2026-02-27", 2)).toBe("2026-03-01");
    // Clocks change in Europe on 29 March and 25 October 2026.
    expect(shift("2026-03-28", 1)).toBe("2026-03-29");
    expect(shift("2026-10-25", -1)).toBe("2026-10-24");
    expect(daysBetween("2026-03-28", "2026-03-30")).toBe(2);
    expect(daysBetween("2026-12-31", "2026-01-01")).toBe(-364);
  });
  it("starts weeks on Monday", () => {
    // 13 Dec 2026 is a Sunday.
    expect(mondayIndex("2026-12-07")).toBe(0);
    expect(mondayIndex("2026-12-13")).toBe(6);
    expect(weekStart("2026-12-13")).toBe("2026-12-07");
    expect(weekStart("2026-12-07")).toBe("2026-12-07");
  });
  it("resolves presets from today", () => {
    expect(range("week", "2026-12-07")).toEqual({ from: "2026-12-07", to: "2026-12-07" });
    expect(range("quarter", "2026-12-10")).toEqual({ from: "2026-09-12", to: "2026-12-10" });
    expect(range("year", "2026-12-10").from).toBe("2025-12-11");
    expect(range("all", "2026-12-10")).toEqual({ from: "2000-01-01", to: "2026-12-10" });
  });
  it("labels dates in English whatever the browser's zone", () => {
    expect(dateLabel("2026-03-14")).toBe("14 Mar 2026");
    expect(dateLabel("2026-03-14T23:30:00Z")).toBe("14 Mar 2026");
    expect(monthLabel("2026-03-14")).toBe("Mar");
    expect(monthLabel("2026-03-14", true)).toBe("Mar 2026");
    expect(isValidDate("2026-03-14")).toBe(true);
    expect(isValidDate("not a date")).toBe(false);
  });
});
