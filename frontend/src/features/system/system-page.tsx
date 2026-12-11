"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { RefreshCw } from "lucide-react";
import { api, unwrap, type Schema } from "@/lib/api";
import { useTimeZone, zoneLabel } from "@/lib/time-zone";
import { elapsedLabel, formatNumber, timestampLabel } from "@/lib/format";
import { ImportProgress } from "@/components/import-progress";
import { Button } from "@/components/ui/button";
import { dateLabel } from "@/lib/dates";

/** Readable names for the Garmin capabilities the backend checks, named and ordered as the import sources. */
const capabilityLabels: Record<string, string> = {
  running: "Running activities",
  health: "All-day health",
  sleep: "Sleep",
  hrv: "HRV",
  weight: "Weight",
  runDetails: "Activity details",
};

type ServiceStatus = Schema<"ServiceState"> | Schema<"WorkerState">;
const serviceLabels: Record<ServiceStatus, string> = {
  online: "online",
  connected: "connected",
  unavailable: "unavailable",
  starting: "starting",
  "heartbeat-delayed": "heartbeat delayed",
  unconfigured: "unconfigured",
  disabled: "disabled",
};
const healthy = (status: ServiceStatus) => status === "online" || status === "connected";

export default function SystemPage() {
  const timeZone = useTimeZone();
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
  const garmin = s.runtime.garmin;
  const order = Object.keys(capabilityLabels);
  const rank = (name: string) => (order.includes(name) ? order.indexOf(name) : order.length);
  const capabilities = [...(sync.data?.capabilities ?? [])].sort(
    (a, b) => rank(a.name) - rank(b.name) || a.name.localeCompare(b.name),
  );
  return (
    <>
      <ul className="system-services" role="list" aria-label="Service health">
        {(
          [
            ["API", s.api],
            ["Database", s.database],
            ["Worker", s.worker],
          ] as const
        ).map(([name, status]) => (
          <li className="system-service" key={name}>
            <span className={`status-dot ${healthy(status) ? "online" : ""}`} />
            <strong>{name}</strong>
            <span>{serviceLabels[status]}</span>
          </li>
        ))}
        <li className="system-service">
          <strong>Last refresh</strong>
          <span>{timestampLabel(s.lastSuccess, timeZone)}</span>
        </li>
        {s.nextRetry && (
          <li className="system-service">
            <strong>Next retry</strong>
            <span>{timestampLabel(s.nextRetry, timeZone)}</span>
          </li>
        )}
        <li className="system-service">
          <strong>Uptime</strong>
          <span>{elapsedLabel(s.runtime.uptimeSeconds)}</span>
        </li>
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
            <h2>Import</h2>
            <span>From {dateLabel(s.historyStart)}</span>
          </div>
          <p className="system-phase">{s.phase}</p>
          {s.checkpoints.length ? (
            <table className="status-table">
              <caption className="visually-hidden">Import progress by source</caption>
              <tbody>
                {s.checkpoints.map((c) => (
                  <tr key={c.name}>
                    <th scope="row">
                      {c.name}
                      {c.note && <small className="status-note">{c.note}</small>}
                    </th>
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
                      status={
                        s.checkpoints.every((c) => c.status === "complete")
                          ? "complete"
                          : "in-progress"
                      }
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
                : "Import progress is unavailable while the database is offline."}
            </p>
          )}
        </section>
        <section className="panel" id="data-availability">
          <div className="panel-heading">
            <h2>Garmin</h2>
            <span>{s.configured ? "Connected" : "Not connected"}</span>
            <SyncNow status={sync.data} />
          </div>
          {capabilities.length ? (
            <table className="status-table">
              <caption className="visually-hidden">Garmin data availability by source</caption>
              <tbody>
                {capabilities.map((c) => (
                  <tr key={c.name}>
                    <th scope="row">{capabilityLabels[c.name] ?? c.name}</th>
                    <td>
                      {c.status === "unavailable" ? (
                        <span className="status-warn">Unavailable from Garmin</span>
                      ) : c.status === "available-no-data" ? (
                        "No records returned"
                      ) : (
                        <span className="status-done">Available</span>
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
          <p className="system-requests">
            {formatNumber(garmin.requests)} requests · {formatNumber(garmin.failures)} failed ·{" "}
            {formatNumber(garmin.rateLimits)} rate limited since startup
          </p>
        </section>
      </div>
      <p className="system-updated">
        Updated {timestampLabel(s.observedAt, timeZone)} {zoneLabel(timeZone)} time
      </p>
    </>
  );
}

/**
 * Starts a Garmin sync on request. Opening System starts none, and the shell's banner is hidden here, so a failed
 * request is reported beside the button.
 */
function SyncNow({ status }: { status?: Schema<"SyncStatus"> }) {
  const client = useQueryClient();
  const sync = useMutation({
    mutationFn: () => unwrap(api.POST("/api/sync", { body: { ifStale: false } })),
    onSettled: () => client.invalidateQueries({ queryKey: ["sync"] }),
  });
  const busy = sync.isPending || !!status?.busy;
  const configured = !!status?.configured;
  return (
    <div className="system-sync">
      {sync.isError && !busy && (
        <span role="alert" className="status-warn">
          Couldn&apos;t start a sync
        </span>
      )}
      <Button
        variant="outline"
        size="sm"
        onClick={() => sync.mutate()}
        disabled={busy || !configured}
        title={configured ? undefined : "Add your Garmin API key to sync"}
      >
        <RefreshCw size={14} className={busy ? "spin" : ""} aria-hidden="true" />
        {busy ? "Syncing…" : "Sync now"}
      </Button>
    </div>
  );
}

/** A source's import state: a bar while it imports, and a word once it is complete or has not started. */
function SourceProgress({
  status,
  progress,
  label,
}: {
  status: Schema<"CheckpointState">;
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
