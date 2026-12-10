"use client";
import { useDashboard } from "@/features/shell/dashboard-context";
import { Activity, Footprints, Heart, Moon } from "lucide-react";
import { type DisplayKind, type Schema } from "@/lib/api";
import { dateLabel, range } from "@/lib/dates";
import { displayLabel, showsUnit } from "@/lib/format";
import WeeklyStreak from "@/components/weekly-streak";
import TerrainSummary from "@/components/terrain";
import StatTrend from "@/components/stat-trend";
import { emptyDates } from "@/lib/selection";
import { rangePresets } from "@/lib/filters";
import { SeriesPanel } from "@/components/series-panel";

export function Stat({
  label,
  value,
  unit,
  display = "number",
  note,
  icon: Icon = Activity,
  tone = "green",
  trend,
}: {
  label: string;
  value?: number | null;
  unit: string;
  display?: DisplayKind;
  note?: string;
  icon?: typeof Activity;
  tone?: string;
  trend?: { metric: string; end?: string };
}) {
  return (
    <div className="stat-card">
      {trend && <StatTrend {...trend} tone={tone} />}
      <div className="stat-label">
        <span>{label}</span>
        <span className={`stat-icon ${tone}`}>
          <Icon size={17} />
        </span>
      </div>
      <div className="stat-value">
        {displayLabel(value, display, unit)}
        {showsUnit(display) && <small>{unit}</small>}
      </div>
      <div className="stat-note">{note ?? "No recent reading"}</div>
    </div>
  );
}
export function Home({ overview, period }: { overview?: Schema<"Overview">; period: string }) {
  const latest = overview?.latest;
  const pointNote = (id: string) =>
    latest?.[id]?.date ? `Recorded ${dateLabel(latest[id].date)}` : "Waiting for Garmin data";
  const end = overview?.today;
  const dates = end ? range(period, end) : emptyDates;
  return (
    <div className="overview-tiles">
      {end ? (
        <TerrainSummary {...dates} periodLabel={rangePresets.find(([id]) => id === period)?.[1]} />
      ) : (
        <div
          className="panel chart-loading chart-placeholder"
          style={{ "--chart-height": "325px" } as React.CSSProperties}
          aria-busy="true"
        >
          Loading running summary…
        </div>
      )}
      {end && <WeeklyStreak end={end} />}
      <div className="stat-grid">
        <Stat
          label="Latest sleep"
          trend={{ metric: "sleep", end }}
          value={latest?.sleep?.value}
          unit="h"
          display="hours"
          note={pointNote("sleep")}
          icon={Moon}
          tone="purple"
        />
        <Stat
          label="Resting heart rate"
          trend={{ metric: "restingHr", end }}
          value={latest?.restingHr?.value}
          unit="bpm"
          note={pointNote("restingHr")}
          icon={Heart}
          tone="rose"
        />
        <Stat
          label="Overnight HRV"
          trend={{ metric: "hrv", end }}
          value={latest?.hrv?.value}
          unit="ms"
          note={pointNote("hrv")}
          icon={Activity}
        />
        <Stat
          label="Running last 7 days"
          trend={{ metric: "distance", end }}
          value={overview?.last7DaysDistanceKm}
          unit="km"
          note={`${overview?.last7DaysRuns ?? 0} runs · ${displayLabel((overview?.last7DaysDurationSeconds ?? 0) / 3600, "hours")} on your feet`}
          icon={Footprints}
          tone="ochre"
        />
      </div>
      <div className="home-charts">
        <SeriesPanel
          title="Running distance"
          subtitle="Weekly total distance · selected period"
          ids="distance"
          selection={{ ...dates, bucket: "week", comparison: "none" }}
          type="bar"
          link="/running"
        />
      </div>
      <div className="two-col">
        <SeriesPanel
          title="Sleep duration"
          subtitle={period === "year" ? "Weekly mean sleep duration" : "Nightly sleep duration"}
          ids="sleep"
          selection={{ ...dates, bucket: period === "year" ? "week" : "day", comparison: "none" }}
          link="/sleep"
          type="bar"
        />
        <SeriesPanel
          title="Resting heart rate"
          subtitle={
            period === "year" ? "Weekly mean resting heart rate" : "Daily resting heart rate"
          }
          ids="restingHr"
          selection={{ ...dates, bucket: period === "year" ? "week" : "day", comparison: "none" }}
          link="/health"
        />
      </div>
    </div>
  );
}

export function OverviewPage() {
  const { overview, overviewPeriod } = useDashboard();
  return <Home overview={overview} period={overviewPeriod} />;
}
