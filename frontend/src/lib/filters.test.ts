import { expect, test } from "vitest";
import {
  filterGroup,
  filterQuery,
  overviewQuery,
  readFilters,
  readOverviewPeriod,
  resolveRange,
  type Filters,
} from "./filters";

const read = (query: string, bucket: "day" | "week" = "day") =>
  readFilters(new URLSearchParams(query), bucket);

test("filters read from the URL fall back to defaults", () => {
  expect(read("")).toEqual({ preset: "quarter", from: "", to: "", bucket: "day" });
  expect(read("", "week").bucket).toBe("week");
  expect(read("range=bogus&bucket=year")).toEqual(read(""));
  // Dates only count for a custom range.
  expect(read("range=year&from=2026-01-01&to=2026-02-01")).toEqual({
    preset: "year",
    from: "",
    to: "",
    bucket: "day",
  });
  expect(read("range=custom&from=2026-01-01")).toMatchObject({ from: "2026-01-01", to: "" });
});

test("filter queries leave defaults out and round-trip", () => {
  expect(filterQuery(read(""), "day")).toBe("");
  expect(filterQuery(read("bucket=week"), "week")).toBe("");
  const query = "?range=custom&from=2026-09-01&to=2026-09-30&bucket=month";
  expect(filterQuery(read(query.slice(1)), "day")).toBe(query);
  expect(filterQuery(read("range=year&bucket=day", "week"), "week")).toBe("?range=year&bucket=day");
});

const filters = (preset: Filters["preset"], from = "", to = ""): Filters => ({
  preset,
  from,
  to,
  bucket: "day",
});

test("a preset resolves once today is known, counting Monday-start weeks", () => {
  expect(resolveRange(filters("quarter")).valid).toEqual({ from: "", to: "" });
  // 10 Dec 2026 is a Thursday.
  expect(resolveRange(filters("week"), "2026-12-10").valid).toEqual({
    from: "2026-12-07",
    to: "2026-12-10",
  });
  expect(resolveRange(filters("lastWeek"), "2026-12-10").valid).toEqual({
    from: "2026-11-30",
    to: "2026-12-06",
  });
  expect(resolveRange(filters("fourWeeks"), "2026-12-10").valid.from).toBe("2026-11-13");
  expect(resolveRange(filters("all"), "2026-12-10", "2019-03-02").valid.from).toBe("2019-03-02");
});

test("a custom range keeps typed dates but charts nothing until they are valid", () => {
  const typing = resolveRange(filters("custom", "2026-02-3", "2026-03-01"));
  expect(typing.dates).toEqual({ from: "2026-02-3", to: "2026-03-01" });
  expect(typing).toMatchObject({ invalidStart: true, invalidEnd: false });
  expect(typing.valid).toEqual({ from: "", to: "" });
  // 30 February is not a date.
  expect(resolveRange(filters("custom", "2026-02-01", "2026-02-30")).invalidEnd).toBe(true);
  const reversed = resolveRange(filters("custom", "2026-03-01", "2026-02-01"));
  expect(reversed).toMatchObject({ invalidStart: true, invalidEnd: true });
  expect(resolveRange(filters("custom", "2026-02-01", "2026-03-01")).valid).toEqual({
    from: "2026-02-01",
    to: "2026-03-01",
  });
});

test("filter groups and the overview period", () => {
  expect(filterGroup("running")).toBe("running");
  expect(filterGroup("explorer")).toBe("daily");
  expect(filterGroup("overview")).toBeUndefined();
  expect(readOverviewPeriod(new URLSearchParams(""))).toBe("fourWeeks");
  expect(readOverviewPeriod(new URLSearchParams("range=year"))).toBe("year");
  expect(readOverviewPeriod(new URLSearchParams("range=week"))).toBe("fourWeeks");
  expect(overviewQuery("fourWeeks")).toBe("");
  expect(overviewQuery("quarter")).toBe("?range=quarter");
});
