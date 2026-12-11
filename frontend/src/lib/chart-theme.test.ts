import { describe, expect, it } from "vitest";
import { chartTheme } from "./chart-theme";

describe("chartTheme", () => {
  // Vitest runs in Node, which has no document, like a page rendering on the server.
  it("builds without a document", () => {
    const theme = chartTheme();
    expect(theme.primary).toBe("");
    expect(theme.fontSize(10)).toBe(10);
  });
});
