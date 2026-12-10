"use client";
import { useId } from "react";
import { useQuery } from "@tanstack/react-query";
import { api, unwrap } from "@/lib/api";
import { useTimeZone, zoneLabel } from "@/lib/time-zone";
import { elapsedLabel, timestampLabel } from "@/lib/format";
import { ImportProgress } from "@/components/import-progress";
import { Button } from "@/components/ui/button";
import { dateLabel } from "@/lib/dates";

function Facts({ items }: { items: [string, React.ReactNode][] }) {
  return (
    <dl className="system-facts">
      {items.map(([label, value]) => (
        <div key={label} style={{ display: "contents" }}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

export default function SystemPage() {
  const timeZone = useTimeZone();
  const operationsCaption = useId();
  const jobsCaption = useId();
  const query = useQuery({
    queryKey: ["system"],
    queryFn: () => unwrap(api.GET("/api/system")),
    refetchInterval: 5000,
  });
  const sync = useQuery({
    queryKey: ["sync"],
    queryFn: () => unwrap(api.GET("/api/sync")),
    refetchInterval: 10000,
  });
  if (query.isError && !query.data)
    return (
      <div className="notice" role="alert">
        Backend status is unavailable.
        <Button variant="outline" onClick={() => query.refetch()}>
          Retry
        </Button>
      </div>
    );
  if (!query.data) return <div className="panel chart-loading">Loading system status…</div>;
  const s = query.data;
  const r = s.runtime;
  const active = r.current;
  const healthy = (status: string) => ["online", "connected"].includes(status);
  return (
    <>
      <ul className="system-services" role="list" aria-label="Service health">
        {[
          ["API", s.api],
          ["Database", s.database],
          ["Worker", s.worker],
        ].map(([name, status]) => (
          <li className="system-service" key={name}>
            <span className={`status-dot ${healthy(status) ? "online" : ""}`} />
            <strong>{name}</strong>
            <span>{status}</span>
          </li>
        ))}
      </ul>
      {query.isError && (
        <div role="alert" className="notice">
          Connection interrupted. Showing the last received status.
          <Button variant="outline" onClick={() => query.refetch()}>
            Retry
          </Button>
        </div>
      )}
      {s.error && (
        <div role="alert" className="notice">
          {s.error}
        </div>
      )}
      <div className="two-col">
        <section className="panel">
          <div className="panel-heading">
            <h2>Current import</h2>
            <span>{active ? "Processing" : "Idle"}</span>
          </div>
          <p className="system-phase">{active?.phase ?? s.phase}</p>
          <Facts
            items={[
              ["Current operation elapsed", active ? elapsedLabel(active.durationSeconds) : "—"],
              [
                "Current operation rows written",
                active?.rowsWritten?.toLocaleString("en-GB") ?? "—",
              ],
              ["Queued / running refresh jobs", `${s.queuedJobs} / ${s.runningJobs}`],
              [
                "Next retry",
                s.jobs.find((j) => j.status === "queued" && j.attempts > 0)
                  ? timestampLabel(
                      s.jobs.find((j) => j.status === "queued" && j.attempts > 0)!.notBefore,
                      timeZone,
                    )
                  : "None scheduled",
              ],
              ["Last successful refresh", timestampLabel(s.lastSuccess, timeZone)],
            ]}
          />
          <p className="muted-hint">
            Historical backfill runs between refresh jobs. Garmin does not say how much data it
            holds, so progress measures how far back in time each source has read.
          </p>
        </section>
        <section className="panel">
          <div className="panel-heading">
            <h2>Backend performance</h2>
            <span>Since startup</span>
          </div>
          <Facts
            items={[
              ["Uptime", elapsedLabel(r.uptimeSeconds)],
              ["Database connectivity check", `${s.databaseLatencyMs.toFixed(1)} ms`],
              ["Garmin requests", r.garmin.requests.toLocaleString("en-GB")],
              [
                "Average Garmin request time",
                r.garmin.averageMs == null
                  ? "No requests yet"
                  : `${r.garmin.averageMs.toFixed(0)} ms`,
              ],
              ["Failed requests / rate limits", `${r.garmin.failures} / ${r.garmin.rateLimits}`],
              ["Retry events", r.garmin.retries.toLocaleString("en-GB")],
              ["Import rows written", r.rowsWritten.toLocaleString("en-GB")],
              ["Average write throughput", `${r.rowsPerMinute.toFixed(1)} rows/min`],
              ["Worker heartbeat", timestampLabel(r.lastHeartbeat, timeZone)],
            ]}
          />
        </section>
        <section className="panel">
          <div className="panel-heading">
            <h2>Import progress</h2>
            <span>{s.historyStart ? `From ${dateLabel(s.historyStart)}` : "Persisted"}</span>
          </div>
          {s.checkpoints.length ? (
            <table className="status-table">
              <caption className="visually-hidden">Import progress by source</caption>
              <tbody>
                {s.checkpoints.map((c) => (
                  <tr key={c.name}>
                    <th scope="row">{c.name}</th>
                    <td>
                      <SourceProgress
                        status={c.status}
                        progress={c.progress}
                        label={`${c.name} imported`}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <th scope="row">All sources</th>
                  <td>
                    <SourceProgress
                      status={s.checkpoints.every((c) => c.status === "complete") ? "complete" : ""}
                      progress={s.importProgress}
                      label="All Garmin history imported"
                    />
                  </td>
                </tr>
              </tfoot>
            </table>
          ) : (
            <p className="muted-hint">
              {s.database === "connected"
                ? "No import has started yet."
                : "Checkpoints unavailable while the database is offline."}
            </p>
          )}
        </section>
        <section className="panel">
          <div className="panel-heading">
            <h2>File processing queue</h2>
            <span>Persisted</span>
          </div>
          <Facts
            items={[
              ["Pending", s.database === "connected" ? s.pendingFiles : "—"],
              ["Processed", s.database === "connected" ? s.completedFiles : "—"],
              ["Unavailable / unsupported", s.database === "connected" ? s.unavailableFiles : "—"],
            ]}
          />
          {s.database === "connected" &&
            s.pendingFiles + s.completedFiles + s.unavailableFiles > 0 && (
              <>
                <progress
                  aria-label="Discovered file queue processed"
                  max={s.pendingFiles + s.completedFiles + s.unavailableFiles}
                  value={s.completedFiles + s.unavailableFiles}
                  style={{ width: "100%", marginTop: 24, accentColor: "var(--primary)" }}
                />
                <p className="muted-hint">
                  Of files discovered so far. The queue can grow during discovery.
                </p>
              </>
            )}
        </section>
      </div>
      <section className="panel" id="data-availability">
        <div className="panel-heading">
          <div>
            <h2>Garmin data availability</h2>
            <p>
              Individual metrics can be missing even when a source is connected. Historical data
              loads in the background, and gaps may fill as import progresses.
            </p>
          </div>
        </div>
        {sync.data?.capabilities.length ? (
          <table className="status-table">
            <caption className="visually-hidden">Garmin data availability by source</caption>
            <tbody>
              {sync.data.capabilities.map((c) => (
                <tr key={c.name}>
                  <th scope="row">{capabilityLabels[c.name] ?? c.name}</th>
                  <td>
                    {c.status === "unavailable" ? (
                      <span className="status-warn">Unavailable from Garmin</span>
                    ) : c.status === "available-no-data" ? (
                      "No records returned"
                    ) : (
                      <span className="status-done">Connected</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="muted-hint">
            {sync.isError
              ? "Data availability could not be loaded."
              : "Data sources are checked during the first import."}
          </p>
        )}
      </section>
      <section className="panel system-table">
        <div className="panel-heading">
          <div>
            <h2>Recent import operations</h2>
            <p>Last 30 operations since startup · includes backfill and refresh work</p>
          </div>
        </div>
        {r.recentOperations.length ? (
          <div
            className="table-scroll"
            tabIndex={0}
            role="region"
            aria-labelledby={operationsCaption}
          >
            <table>
              <caption id={operationsCaption} className="visually-hidden">
                Recent import operations
              </caption>
              <thead>
                <tr>
                  <th scope="col">Started</th>
                  <th scope="col">Phase</th>
                  <th scope="col">Outcome</th>
                  <th scope="col">Duration</th>
                  <th scope="col">Rows written</th>
                </tr>
              </thead>
              <tbody>
                {r.recentOperations.map((o, i) => (
                  <tr key={`${o.startedAt}-${i}`}>
                    <th scope="row">{timestampLabel(o.startedAt, timeZone)}</th>
                    <td>{o.phase}</td>
                    <td>{o.status}</td>
                    <td>{elapsedLabel(o.durationSeconds)}</td>
                    <td>{o.rowsWritten}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="muted-hint">No completed operations since backend startup.</p>
        )}
      </section>
      <section className="panel system-table">
        <div className="panel-heading">
          <div>
            <h2>Refresh job history</h2>
            <p>Last 30 persisted jobs · turnaround includes queue and retry waits</p>
          </div>
        </div>
        {s.jobs.length ? (
          <div className="table-scroll" tabIndex={0} role="region" aria-labelledby={jobsCaption}>
            <table>
              <caption id={jobsCaption} className="visually-hidden">
                Refresh job history
              </caption>
              <thead>
                <tr>
                  <th scope="col">Job</th>
                  <th scope="col">Requested</th>
                  <th scope="col">Completed</th>
                  <th scope="col">Status</th>
                  <th scope="col">Retries</th>
                  <th scope="col">Turnaround</th>
                </tr>
              </thead>
              <tbody>
                {s.jobs.map((j) => (
                  <tr key={j.id}>
                    <th scope="row">#{j.id}</th>
                    <td>{timestampLabel(j.requestedAt, timeZone)}</td>
                    <td>{timestampLabel(j.completedAt, timeZone)}</td>
                    <td>{j.status}</td>
                    <td>{j.attempts}</td>
                    <td>{elapsedLabel(j.turnaroundSeconds)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="muted-hint">
            {s.database === "connected"
              ? "No refresh jobs recorded."
              : "Job history unavailable while the database is offline."}
          </p>
        )}
      </section>
      <p className="muted-hint">
        Request counters and operation timings reset when the backend restarts. Rows written include
        inserts and updates to import records, payloads, and source status, so they are not counts
        of unique records. Throughput is averaged over uptime. Refresh jobs and checkpoints survive
        restarts.
      </p>
      <p className="system-updated">
        Updated {timestampLabel(s.observedAt, timeZone)} {zoneLabel(timeZone)} time · refreshes
        every 5 seconds
      </p>
    </>
  );
}

/** A source's import state: a bar while it imports, and a word once it is complete or has not started. */
function SourceProgress({
  status,
  progress,
  label,
}: {
  status: string;
  progress: number | null | undefined;
  label: string;
}) {
  if (status === "complete") return <span className="status-done">Complete</span>;
  return (
    <span className="import-cell">
      {status === "retrying" && <span className="status-warn">Retrying</span>}
      {progress == null ? "Pending" : <ImportProgress value={progress} label={label} />}
    </span>
  );
}

/** Readable names for the Garmin capabilities the backend checks, named as on the import sources. */
const capabilityLabels: Record<string, string> = {
  running: "Running activities",
  health: "All-day health",
  sleep: "Sleep",
  hrv: "HRV",
  weight: "Weight",
  runDetails: "Activity details",
};
