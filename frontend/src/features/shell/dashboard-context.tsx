"use client";
import { createContext, useContext } from "react";
import type { Schema } from "@/lib/api";
import type { Selection } from "@/lib/selection";

/** What the shell's filters and header share with the page below them. */
export type DashboardState = {
  selection: Selection;
  /** Today in the configured time zone, once the overview has loaded. */
  end?: string;
  earliest?: string | null;
  overview?: Schema<"Overview">;
  overviewPeriod: string;
  /** The Running page and the run list carry the running date range in their links. */
  runsHref: string;
  runListBackHref: string;
};

export const DashboardContext = createContext<DashboardState | null>(null);

export function useDashboard() {
  const state = useContext(DashboardContext);
  if (!state) throw new Error("useDashboard needs the dashboard shell.");
  return state;
}
