"use client";
import Link from "next/link";
import { useId } from "react";
import { ChevronLeft, Footprints, Heart, TrendingUp } from "lucide-react";
import { type DisplayKind } from "@/lib/api";
import { dateLabel } from "@/lib/dates";
import { displayLabel, durationLabel, timeOfDay, valueLabel } from "@/lib/format";
import { useDashboard } from "@/features/shell/dashboard-context";
import type { ChartSeries } from "@/components/chart";
import { Chart } from "@/components/dynamic-chart";
import { Stat } from "@/features/overview/home";
import { useRun } from "@/features/running/use-run";
import { routePath, type RouteShape } from "@/lib/route-layout";

// Seconds per km faster (green) or slower (rose) than the run average, and a few seconds either way reads as even.
export function PaceDiff({
  lapPace,
  averagePace,
}: {
  lapPace: number | null;
  averagePace: number | null | undefined;
}) {
  if (lapPace == null || averagePace == null) return <>—</>;
  const seconds = Math.round((lapPace - averagePace) * 60);
  const tone = Math.abs(seconds) < 3 ? "even" : seconds < 0 ? "faster" : "slower";
  const sign = seconds < 0 ? "−" : seconds > 0 ? "+" : "±";
  return (
    <span className={`pace-diff ${tone}`}>
      {sign}
      {displayLabel(Math.abs(seconds) / 60, "pace")}
    </span>
  );
}
export const runCharts = [
  {
    title: "Heart rate through your run",
    key: "heartRate",
    name: "Heart rate",
    unit: "bpm",
    display: "number",
  },
  { title: "Pace through your run", key: "pace", name: "Pace", unit: "min/km", display: "pace" },
  {
    title: "Elevation profile",
    key: "elevationM",
    name: "Elevation",
    unit: "m",
    display: "number",
  },
  {
    title: "Cadence through your run",
    key: "cadence",
    name: "Cadence",
    unit: "spm",
    display: "number",
  },
] as const;
/** The run's simplified outline. It carries no location. */
function RunOutline({ route }: { route: RouteShape }) {
  return (
    <figure className="run-outline">
      <svg viewBox="-1.08 -1.08 2.16 2.16" aria-hidden="true" focusable="false">
        <path d={routePath(route.segments)} vectorEffect="non-scaling-stroke" />
      </svg>
      <figcaption>
        Simplified route with the ends trimmed. The outline may still be recognizable.
      </figcaption>
    </figure>
  );
}
// The run's name and when it started, with the way back to the Running page and its last filters.
function RunHeading({ run }: { run?: { name: string; date: string; startedAt: string } }) {
  const { runningHref, timeZone } = useDashboard();
  return (
    <div className="page-heading">
      <Link className="header-back" href={runningHref} aria-label="Running" title="Running">
        <ChevronLeft size={18} />
      </Link>
      <div className="page-heading-title">
        <h1 className="header-title">{run?.name ?? "Run details"}</h1>
        {run && (
          <p className="header-subtitle">
            {dateLabel(run.date)} · {timeOfDay(run.startedAt, timeZone)}
          </p>
        )}
      </div>
    </div>
  );
}

export function RunView({ id }: { id: string }) {
  const run = useRun(id);
  const captionId = useId();
  if (run.isError)
    return (
      <>
        <RunHeading />
        <div className="notice">
          This run could not be loaded. <Link href="/running">Running</Link>
        </div>
      </>
    );
  const data = run.data;
  const r = data?.activity;
  const sampleSeries = (
    key: (typeof runCharts)[number]["key"],
    name: string,
    unit: string,
    display: DisplayKind,
  ): ChartSeries[] => [
    {
      name,
      metricId: key,
      unit,
      display,
      pointLabel: "Distance (km) or sample time (UTC)",
      points:
        data?.samples.map((s) => ({
          recordedAt: s.timestamp ?? data.activity.date,
          date:
            s.distanceKm != null
              ? `${s.distanceKm.toFixed(2)} km`
              : (s.timestamp ?? "").slice(11, 19),
          // Standing still records 0 spm, so show it as a gap rather than stretching the axis to zero.
          value: key === "cadence" && s.cadence === 0 ? null : s[key],
        })) ?? [],
    },
  ];
  const lapPace = (l: NonNullable<typeof data>["laps"][number]) =>
    l.distanceKm && l.durationSeconds != null ? l.durationSeconds / 60 / l.distanceKm : null;
  const lapPaceSeries: ChartSeries[] = [
    {
      name: "Lap pace",
      metricId: "pace",
      unit: "min/km",
      display: "pace",
      pointLabel: "Lap",
      points:
        data?.laps.map((l) => ({
          date: `Lap ${l.index}`,
          recordedAt: data.activity.date,
          value: lapPace(l),
        })) ?? [],
    },
  ];
  const outline = data?.route ?? undefined;
  return (
    <>
      <RunHeading run={r} />
      <div className={outline ? "run-summary" : undefined}>
        <div className="stat-grid">
          <Stat
            label="Distance"
            value={r?.distanceKm}
            unit="km"
            note="Recorded distance"
            icon={Footprints}
          />
          <Stat
            label="Time on feet"
            value={r && r.durationSeconds / 3600}
            unit="h"
            display="hours"
            note="Timer duration"
          />
          <Stat
            label="Average pace"
            value={r?.pace}
            unit="min/km"
            display="pace"
            note="Timer duration / distance"
            icon={TrendingUp}
          />
          <Stat
            label="Average heart rate"
            value={r?.averageHr}
            unit="bpm"
            note="Activity average"
            icon={Heart}
            tone="rose"
          />
        </div>
        {outline && <RunOutline route={outline} />}
      </div>
      {r && r.detailStatus !== "available" && (
        <div className="notice">
          {r.detailStatus === "pending"
            ? "Laps and samples are waiting for the background import."
            : "Detailed samples are unavailable for this activity’s source file."}
        </div>
      )}
      <div className="two-col" aria-busy={!data}>
        {runCharts.map(({ title, key, name, unit, display }, index) => (
          <section key={key} className="panel">
            <div className="panel-heading">
              <h2>{title}</h2>
            </div>
            {data ? (
              <Chart series={sampleSeries(key, name, unit, display)} />
            ) : (
              <div className="chart-loading chart-placeholder">{index === 0 && "Loading run…"}</div>
            )}
          </section>
        ))}
        <section
          className="panel panel-wide"
          style={{ "--chart-height": "240px" } as React.CSSProperties}
        >
          <div className="panel-heading">
            <h2>Laps</h2>
            {data && <span>{data.laps.length} recorded</span>}
          </div>
          {data ? (
            <Chart series={lapPaceSeries} type="bar" scaleValueAxis />
          ) : (
            <div className="chart-loading chart-placeholder" />
          )}
          {data && (
            <>
              <p className="chart-footnote">
                Diff compares each lap’s pace with the average for this run
                {r?.pace == null ? "." : ` (${displayLabel(r.pace, "pace")} /km).`}
              </p>
              <div
                className="table-scroll activity-table"
                tabIndex={0}
                role="region"
                aria-labelledby={captionId}
              >
                <table>
                  <caption className="visually-hidden" id={captionId}>
                    Run laps
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">Lap</th>
                      <th scope="col">Distance</th>
                      <th scope="col">Duration</th>
                      <th scope="col">Pace</th>
                      <th scope="col">Diff</th>
                      <th scope="col">HR</th>
                      <th scope="col">Cadence</th>
                      <th scope="col">Ascent</th>
                      <th scope="col">Descent</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.laps.map((l) => (
                      <tr key={l.index}>
                        <th scope="row">{l.index}</th>
                        <td>{valueLabel(l.distanceKm, "km")} km</td>
                        <td>{durationLabel(l.durationSeconds)}</td>
                        <td>{displayLabel(lapPace(l), "pace")}</td>
                        <td>
                          <PaceDiff lapPace={lapPace(l)} averagePace={data.activity.pace} />
                        </td>
                        <td>{valueLabel(l.averageHr, "bpm")}</td>
                        <td>
                          {l.averageCadence != null
                            ? `${valueLabel(l.averageCadence, "spm")} spm`
                            : "—"}
                        </td>
                        <td>{l.ascentM != null ? `${valueLabel(l.ascentM, "m")} m` : "—"}</td>
                        <td>{l.descentM != null ? `${valueLabel(l.descentM, "m")} m` : "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </section>
      </div>
      <p className="muted-hint">
        Charts show up to 2,000 sampled points for responsiveness. Original records are retained in
        PostgreSQL.
      </p>
    </>
  );
}
