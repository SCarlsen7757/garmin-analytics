// Reads the chart colours from the page's CSS variables. Chart options are also built while a page renders on the
// server, where there is no document: colours are then empty and the base font 16px. ECharts only draws in the
// browser, where the options are built again with the real values, and no theme value is rendered as markup.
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
