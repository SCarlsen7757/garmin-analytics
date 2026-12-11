"use client";
import { useId } from "react";
import { useDashboard } from "@/features/shell/dashboard-context";
import { Activity, Footprints, Heart, Moon } from "lucide-react";
import { type DisplayKind, type Schema } from "@/lib/api";
import { range } from "@/lib/dates";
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
  trend?: { metric: string; end?: string; rollingTotal?: number };
}) {
  return (
    <div className="stat-card">
      {trend && <StatTrend {...trend} tone={tone} />}
      <span className={`stat-icon ${tone}`} aria-hidden="true">
        <Icon size={20} />
      </span>
      {/* The value shows above its label, while the DOM keeps the label first. */}
      <div className="stat-body">
        <div className="stat-label">{label}</div>
        <div className="stat-value">
          {displayLabel(value, display, unit)}
          {showsUnit(display) && <small>{unit}</small>}
        </div>
        {note && <div className="stat-note">{note}</div>}
      </div>
    </div>
  );
}
const overviewPeriods = rangePresets.filter(([id]) =>
  ["fourWeeks", "quarter", "year"].includes(id),
);

export function Home({
  overview,
  period,
  onPeriod,
}: {
  overview?: Schema<"Overview">;
  period: string;
  onPeriod: (period: string) => void;
}) {
  const controlId = useId();
  const latest = overview?.latest;
  const end = overview?.today;
  const dates = end ? range(period, end) : emptyDates;
  const periodLabel = rangePresets.find(([id]) => id === period)?.[1];
  // The period sits in the summary tile and sets the dates of the charts further down too.
  const periodControl = (
    <div className="control-pill terrain-period">
      <label className="visually-hidden" htmlFor={`${controlId}-period`}>
        Overview period
      </label>
      <select id={`${controlId}-period`} value={period} onChange={(e) => onPeriod(e.target.value)}>
        {overviewPeriods.map(([value, label]) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </select>
    </div>
  );
  return (
    <div className="overview-tiles">
      {end ? (
        <TerrainSummary {...dates} periodLabel={periodLabel} control={periodControl} />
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
          icon={Moon}
          tone="purple"
        />
        <Stat
          label="Resting heart rate"
          trend={{ metric: "restingHr", end }}
          value={latest?.restingHr?.value}
          unit="bpm"
          icon={Heart}
          tone="rose"
        />
        <Stat
          label="Overnight HRV"
          trend={{ metric: "hrv", end }}
          value={latest?.hrv?.value}
          unit="ms"
          icon={Activity}
        />
        <Stat
          label="Running last 7 days"
          trend={{ metric: "distance", end, rollingTotal: 7 }}
          value={overview?.last7DaysDistanceKm}
          unit="km"
          icon={Footprints}
          tone="ochre"
        />
      </div>
      <div className="home-charts">
        <SeriesPanel
          title="Running distance"
          subtitle={`Weekly total distance · ${periodLabel}`}
          ids="distance"
          selection={{ ...dates, bucket: "week", comparison: "none" }}
          type="bar"
          link="/running"
        />
      </div>
      <div className="two-col">
        <SeriesPanel
          title="Sleep duration"
          subtitle={`${period === "year" ? "Weekly mean sleep duration" : "Nightly sleep duration"} · ${periodLabel}`}
          ids="sleep"
          selection={{ ...dates, bucket: period === "year" ? "week" : "day", comparison: "none" }}
          link="/sleep"
          type="bar"
        />
        <SeriesPanel
          title="Resting heart rate"
          subtitle={`${period === "year" ? "Weekly mean resting heart rate" : "Daily resting heart rate"} · ${periodLabel}`}
          ids="restingHr"
          selection={{ ...dates, bucket: period === "year" ? "week" : "day", comparison: "none" }}
          link="/health"
        />
      </div>
    </div>
  );
}

export function OverviewPage() {
  const { overview, overviewPeriod, setOverviewPeriod } = useDashboard();
  return <Home overview={overview} period={overviewPeriod} onPeriod={setOverviewPeriod} />;
}
