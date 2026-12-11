import type { EChartsCoreOption } from "echarts/core";
import type { chartTheme } from "./chart-theme";

export type Option = EChartsCoreOption;
// The colours and font sizes a chart is drawn with, read from the page once its canvas exists.
export type Theme = ReturnType<typeof chartTheme>;

// The options every chart starts from: animation unless the reader asked for less motion, no
// generated aria label (each figure describes itself), and a themed plain-text tooltip.
export function baseOption(theme: Theme, reducedMotion: boolean, trigger: "axis" | "item") {
  return {
    animation: !reducedMotion,
    aria: { enabled: true, label: { enabled: false } },
    tooltip: { ...theme.tooltip, renderMode: "richText", trigger },
  };
}
