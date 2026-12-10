"use client";
import dynamic from "next/dynamic";

export const Chart = dynamic(() => import("./chart"), {
  ssr: false,
  loading: () => (
    <div className="chart-loading chart-placeholder" aria-busy="true">
      Preparing chart…
    </div>
  ),
});
