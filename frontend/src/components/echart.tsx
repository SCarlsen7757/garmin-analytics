"use client";
import { useEffect, useRef, type RefObject } from "react";
import * as echarts from "echarts/core";
import { barSpacing } from "@/lib/chart-data";
import { Button } from "./ui/button";

export const prefersReducedMotion = () =>
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

// One ECharts instance per mounted canvas: created when the canvas appears, resized with it and disposed
// with it. Callers set options on chartRef in their own effect, declared after this hook, so data changes go
// through setOption and animate in place. refitRef runs after every resize, and after zooming when refitOnZoom
// is set; onDispose lets a caller forget state tied to the old instance.
export function useECharts(
  active: boolean,
  { refitOnZoom = false, onDispose }: { refitOnZoom?: boolean; onDispose?: () => void } = {},
) {
  const ref = useRef<HTMLDivElement>(null);
  const chartRef = useRef<echarts.ECharts | null>(null);
  const refitRef = useRef<() => void>(() => {});
  const disposed = useRef(onDispose);
  useEffect(() => {
    disposed.current = onDispose;
  });
  useEffect(() => {
    if (!ref.current || !active) return;
    const chart = echarts.init(ref.current);
    chartRef.current = chart;
    if (refitOnZoom) chart.on("datazoom", () => refitRef.current());
    const observer = new ResizeObserver(() => {
      chart.resize();
      refitRef.current();
    });
    observer.observe(ref.current);
    return () => {
      observer.disconnect();
      chart.dispose();
      chartRef.current = null;
      disposed.current?.();
    };
  }, [active, refitOnZoom]);
  return { ref, chartRef, refitRef } as {
    ref: RefObject<HTMLDivElement | null>;
    chartRef: RefObject<echarts.ECharts | null>;
    refitRef: RefObject<() => void>;
  };
}

// Sets bar width and gaps so the visible bars fill the plot area evenly.
export function fitBars(
  chart: echarts.ECharts,
  seriesIds: string[],
  plotWidth: number,
  count: number,
  groups: number,
) {
  const spacing = barSpacing(plotWidth, count, groups);
  chart.setOption({ series: seriesIds.map((id) => ({ id, ...spacing })) });
}

export function ChartError({ onRetry }: { onRetry: () => unknown }) {
  return (
    <div role="alert" className="chart-empty chart-placeholder">
      Could not load this chart.
      <Button variant="outline" onClick={() => onRetry()}>
        Retry
      </Button>
    </div>
  );
}
