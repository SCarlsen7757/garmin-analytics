// Reads the chart colours from the page's CSS variables. Charts read it in the effect that draws them, once their
// canvas exists, and pass it to the builders of their options. Without a document, as when a page renders on the
// server, colours are empty and the base font 16px, so a stray call there cannot crash the render.
export function chartTheme() {
  const rootStyle =
    typeof document === "undefined" ? null : getComputedStyle(document.documentElement);
  const cssColor = (token: string) => rootStyle?.getPropertyValue(token).trim() ?? "";
  const rootFontPx = parseFloat(rootStyle?.fontSize ?? "") || 16;
  const fontSize = (px: number) => (px * rootFontPx) / 16;
  return {
    cssColor,
    fontSize,
    muted: cssColor("--muted"),
    axis: cssColor("--chart-axis"),
    grid: cssColor("--chart-grid"),
    primary: cssColor("--primary"),
    sleep: cssColor("--sleep"),
    health: cssColor("--health"),
    blue: cssColor("--chart-blue"),
    warn: cssColor("--warn"),
    neutral: cssColor("--chart-neutral"),
    tooltip: {
      backgroundColor: cssColor("--chart-tooltip-background"),
      shadowColor: cssColor("--chart-tooltip-shadow"),
      textStyle: { color: cssColor("--chart-tooltip-text"), fontSize: fontSize(14) },
    },
  };
}
