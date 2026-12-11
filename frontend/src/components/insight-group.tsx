"use client";
import { Suspense } from "react";
import { LoadingPanel } from "@/components/loading-panel";
import type { InsightSelection } from "@/lib/selection";

/** One insight panel's place in its grid: its chart height (280px by default) and whether it spans both columns. */
export type PanelSlot = { height?: number; wide?: boolean };

/** Insight panels that load lazily, with a skeleton of the same layout until they and their range are ready. */
export function InsightGroup({
  panels,
  selection,
  children,
}: {
  /** The panels' layout, or how many panels of the default size. */
  panels: readonly PanelSlot[] | number;
  selection: InsightSelection;
  children: React.ReactNode;
}) {
  const slots: readonly PanelSlot[] =
    typeof panels === "number" ? Array.from({ length: panels }, () => ({})) : panels;
  const fallback = slots.map(({ height, wide }, index) => (
    <LoadingPanel key={index} height={height} wide={wide} />
  ));
  return (
    <Suspense fallback={fallback}>{selection.from && selection.to ? children : fallback}</Suspense>
  );
}
