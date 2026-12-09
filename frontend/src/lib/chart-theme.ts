export function chartTheme() {
  const rootStyle = getComputedStyle(document.documentElement);
  const cssColor = (token: string) => rootStyle.getPropertyValue(token).trim();
  const rootFontPx = parseFloat(rootStyle.fontSize);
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
    comparison: cssColor("--chart-comparison"),
    tooltip: {
      backgroundColor: cssColor("--chart-tooltip-background"),
      shadowColor: cssColor("--chart-tooltip-shadow"),
      textStyle: { color: cssColor("--chart-tooltip-text"), fontSize: fontSize(14) },
    },
  };
}
