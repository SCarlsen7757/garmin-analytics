"use client";
import { Suspense } from "react";
import { LoadingPanel } from "@/components/loading-panel";
import type { Selection } from "@/lib/selection";

export function InsightGroup({
  heights,
  selection,
  children,
}: {
  heights: number[];
  selection: Selection;
  children: React.ReactNode;
}) {
  const fallback = heights.map((height, index) => (
    <LoadingPanel key={index} height={height} wide={index === 4} />
  ));
  return (
    <Suspense fallback={fallback}>{selection.from && selection.to ? children : fallback}</Suspense>
  );
}
