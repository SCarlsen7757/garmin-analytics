"use client";
import { createContext, useContext } from "react";
import type { Bucket, Schema } from "@/lib/api";
import type { OverviewPeriod, Preset } from "@/lib/filters";
import type { Selection } from "@/lib/selection";

/** The date range a page shows: its preset and the dates on screen, which a custom range holds as typed. */
export type RangeState = {
  preset: Preset;
  from: string;
  to: string;
  /** The last selectable day: today once it is known. */
  end?: string;
  invalidStart: boolean;
  invalidEnd: boolean;
  /** The id of the invalid-range message, which the date inputs point to while it shows. */
  errorId: string;
  setPreset: (preset: Preset) => void;
  setDates: (dates: Partial<{ from: string; to: string }>) => void;
};

/** What the shell shares with the page below it. The shell keeps the filters in the URL; pages show their controls. */
export type DashboardState = {
  selection: Selection;
  /** Today in the configured time zone, once the overview has loaded. */
  end?: string;
  earliest?: string | null;
  overview?: Schema<"Overview">;
  overviewPeriod: OverviewPeriod;
  setOverviewPeriod: (period: OverviewPeriod) => void;
  range: RangeState;
  setBucket: (bucket: Bucket) => void;
  /** The Running page and the run list carry the running date range in their links. */
  runsHref: string;
  runListBackHref: string;
  /** The Running page with its last filters, where a run's page leads back to. */
  runningHref: string;
  /** The backend's IANA zone, once loaded. */
  timeZone?: string;
};

export const DashboardContext = createContext<DashboardState | null>(null);

export function useDashboard() {
  const state = useContext(DashboardContext);
  if (!state) throw new Error("useDashboard needs the dashboard shell.");
  return state;
}
