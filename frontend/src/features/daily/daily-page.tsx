"use client";
import { lazy } from "react";
import { useDashboard } from "@/features/shell/dashboard-context";

const SleepInsights = lazy(() =>
  import("./sleep-insights").then((m) => ({ default: m.SleepInsights })),
);
const HealthInsights = lazy(() =>
  import("./health-insights").then((m) => ({ default: m.HealthInsights })),
);
import { healthLayout, sleepLayout } from "./insight-layout";
import { type Bucket } from "@/lib/api";
import type { ChartType } from "@/components/chart";
import RunningCalendar from "@/components/running-calendar";
import { SeriesPanel } from "@/components/series-panel";
import { InsightGroup } from "@/components/insight-group";
import { GroupByControl, PageFilters, WhenRangeValid } from "@/components/date-controls";

export const pageGroups: Record<
  string,
  {
    title: string;
    description: string;
    charts: {
      // Left out when the metric's own label is the title.
      title?: string;
      ids: string;
      type?: ChartType;
      daily?: boolean;
      minutes?: boolean;
      rolling?: boolean;
    }[];
  }[]
> = {
  sleep: [
    {
      title: "Sleep over time",
      description: "Sleep quantity and score, each on its own scale.",
      charts: [{ ids: "sleep", type: "bar" }, { ids: "sleepScore" }],
    },
    {
      title: "Sleep composition",
      description: "Incomplete stage readings leave a blank bar.",
      charts: [
        { title: "Sleep stages", ids: "light,deep,rem", type: "stacked-bar", daily: true },
        { ids: "awake", type: "bar", daily: true, minutes: true },
      ],
    },
  ],
  health: [
    {
      title: "Recovery trends",
      description:
        "Daily readings are noisy, so the bold line is the 7-day average. Falling resting heart rate and rising HRV point to good recovery.",
      charts: [
        { ids: "restingHr", rolling: true },
        { ids: "hrv", rolling: true },
      ],
    },
    {
      title: "Stress & energy",
      description:
        "Average stress and peak Body Battery use separate 0–100 scales. Peak Body Battery mostly reflects the night before.",
      charts: [
        { ids: "stress", rolling: true },
        { title: "Peak Body Battery", ids: "bodyBattery", rolling: true },
      ],
    },
    {
      title: "Movement & weight",
      description:
        "Recorded steps and weight over the selected period. Weigh-ins fluctuate daily, so follow the 7-day average.",
      charts: [
        { ids: "steps", type: "bar" },
        { title: "Weight over time", ids: "weight", rolling: true },
      ],
    },
  ],
};
export function measurementSubtitle(id: string, bucket: Bucket, rolling = false) {
  if (id === "light,deep,rem") return "";
  if (rolling && bucket === "day") return "Daily readings and 7-day average";
  const period = bucket === "day" ? "Daily" : bucket === "week" ? "Weekly" : "Monthly";
  if (id === "steps") return `${period} total steps`;
  if (bucket !== "day")
    return `${period} mean of ${id === "bodyBattery" ? "daily peaks" : "available observations"}`;
  return "";
}
export function DailyPage({ page }: { page: "sleep" | "health" }) {
  const { selection, end, earliest } = useDashboard();
  return (
    <>
      {end && (
        <RunningCalendar
          kind={page === "health" ? "walking" : "sleep"}
          end={end}
          earliest={earliest}
        />
      )}
      {/* Sleep groups only its first section, so its grouping sits there; Health groups every trend. */}
      <PageFilters grouping={page === "health"} />
      <WhenRangeValid>
        {pageGroups[page]?.map((group, index) => (
          <section
            key={group.title}
            aria-labelledby={`${page}-group-${index}`}
            className="running-chart-group"
          >
            <div className="running-group-heading">
              <div>
                <h2 id={`${page}-group-${index}`}>{group.title}</h2>
                <p>{group.description}</p>
              </div>
              {page === "sleep" && index === 0 && <GroupByControl />}
            </div>
            <div className="two-col">
              {group.charts.map(({ daily, ...chart }) => (
                <SeriesPanel
                  key={chart.ids}
                  {...chart}
                  headingLevel={3}
                  subtitle={measurementSubtitle(
                    chart.ids,
                    daily ? "day" : selection.bucket,
                    chart.rolling,
                  )}
                  selection={daily ? { ...selection, bucket: "day" } : selection}
                />
              ))}
            </div>
          </section>
        ))}
        <section aria-labelledby={`${page}-patterns-title`} className="running-chart-group">
          <div className="running-group-heading">
            <h2 id={`${page}-patterns-title`}>
              {page === "sleep" ? "Sleep patterns" : "Health patterns"}
            </h2>
            <p>
              {page === "sleep"
                ? "Schedule and duration across individual nights. Bedtime-to-wake spans can include awake time."
                : "Relationships and variation across daily readings, which do not establish cause."}
            </p>
          </div>
          <div className="two-col">
            <InsightGroup
              panels={Object.values(page === "sleep" ? sleepLayout : healthLayout)}
              selection={selection}
            >
              {page === "sleep" ? (
                <SleepInsights selection={selection} />
              ) : (
                <HealthInsights selection={selection} />
              )}
            </InsightGroup>
          </div>
        </section>
      </WhenRangeValid>
    </>
  );
}
