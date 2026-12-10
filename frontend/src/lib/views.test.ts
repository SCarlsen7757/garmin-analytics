import { expect, test } from "vitest";
import { getViewTitle, parseView } from "./views";

test("dashboard paths map to their views", () => {
  expect(parseView("/")).toEqual({ page: "overview" });
  expect(parseView("/sleep")).toEqual({ page: "sleep" });
  expect(parseView("/running/runs")).toEqual({ page: "running", activityId: "runs" });
  expect(parseView("/running/42")).toEqual({ page: "running", activityId: "42" });
  for (const path of ["/nope", "/sleep/42", "/running/abc", "/running/42/laps"])
    expect(parseView(path)).toEqual({ page: "not-found" });
  expect(getViewTitle("not-found")).toBe("Page not found");
  expect(getViewTitle("running", "runs")).toBe("Your runs");
});
