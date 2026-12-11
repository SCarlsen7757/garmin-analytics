import type { Theme } from "@/lib/chart-options";

// A fixed theme for unit tests of chart builders, with real colours and fonts at 1.25 times the base size.
const colors: Record<string, string> = {
  "--muted": "#8a9ba8",
  "--chart-axis": "#3a4a56",
  "--chart-grid": "#2a3640",
  "--primary": "#4fb3a9",
  "--sleep": "#9b8cff",
  "--health": "#ff7a8a",
  "--chart-blue": "#5b9cff",
  "--warn": "#f0a04b",
  "--chart-neutral": "#6b7b88",
};
const cssColor = (token: string) => colors[token] ?? "";
const fontSize = (px: number) => px * 1.25;
export const testTheme: Theme = {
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
    backgroundColor: "#101820",
    shadowColor: "#00000080",
    textStyle: { color: "#e8eef2", fontSize: fontSize(14) },
  },
};
