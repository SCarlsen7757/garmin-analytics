import { expect, test } from "vitest";
import { filterQuery, readFilters } from "./filters";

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
