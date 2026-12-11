import { describe, expect, it } from "vitest";
import { testTheme as theme } from "@/components/insights/test-theme";
import { baseOption } from "./chart-options";

describe("baseOption", () => {
  it("animates unless the reader prefers reduced motion", () => {
    expect(baseOption(theme, false, "item").animation).toBe(true);
    expect(baseOption(theme, true, "item").animation).toBe(false);
  });

  it("uses the theme's tooltip as plain text for the given trigger", () => {
    expect(baseOption(theme, false, "axis")).toEqual({
      animation: true,
      aria: { enabled: true, label: { enabled: false } },
      tooltip: { ...theme.tooltip, renderMode: "richText", trigger: "axis" },
    });
  });
});
