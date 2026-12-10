"use client";
import { useEffect, useRef } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { RefreshCw } from "lucide-react";
import { ImportProgress } from "@/components/import-progress";
import { Button } from "@/components/ui/button";
import { api, unwrap } from "@/lib/api";
import { dateLabel } from "@/lib/dates";
import { timeOfDay } from "@/lib/format";

type Health = {
  tone: "busy" | "warn" | "error";
  title: string;
  detail: string;
  /** The share of history imported, shown as a bar while an import runs. */
  progress?: number | null;
} | null;

/** The Garmin sync status and its header summary, which stays empty while everything is healthy. */
export function useSync(page: string, timeZone: string | undefined) {
  const client = useQueryClient();
  const status = useQuery({
    queryKey: ["sync"],
    queryFn: () => unwrap(api.GET("/api/sync")),
    refetchInterval: 10000,
    enabled: page !== "system",
  });
  const sync = useMutation({
    mutationFn: (ifStale: boolean) => unwrap(api.POST("/api/sync", { body: { ifStale } })),
    onSuccess: () => client.invalidateQueries({ queryKey: ["sync"] }),
  });
  useEffect(() => {
    if (page !== "system") sync.mutate(true); /* System is read-only on opening. */
  }, [page]); // eslint-disable-line react-hooks/exhaustive-deps
  // Data queries do not poll. They refresh when new data has arrived, as the sync status shows.
  const refreshData = () =>
    client.invalidateQueries({
      predicate: (query) => !["sync", "config", "metrics"].includes(String(query.queryKey[0])),
    });
  // A finished sync brings new data. The first reading only records the time.
  const lastSuccessSeen = useRef(status.data?.lastSuccess);
  useEffect(() => {
    const value = status.data?.lastSuccess;
    if (!value) return;
    if (lastSuccessSeen.current && lastSuccessSeen.current !== value) refreshData();
    lastSuccessSeen.current = value;
  }, [status.data?.lastSuccess]); // eslint-disable-line react-hooks/exhaustive-deps
  // An import adds history without finishing a sync, so refresh at most once a minute while it progresses,
  // and once more when it completes.
  const progress = status.data
    ? status.data.historyComplete
      ? "complete"
      : `${status.data.phase}|${JSON.stringify(status.data.backfill)}`
    : undefined;
  const progressSeen = useRef<string>(undefined);
  const progressRefreshedAt = useRef(0);
  useEffect(() => {
    if (!progress) return;
    if (progressSeen.current === undefined) {
      progressSeen.current = progress;
      progressRefreshedAt.current = status.dataUpdatedAt;
      return;
    }
    if (progress === progressSeen.current) return;
    if (status.dataUpdatedAt - progressRefreshedAt.current < 60_000) return;
    progressSeen.current = progress;
    progressRefreshedAt.current = status.dataUpdatedAt;
    refreshData();
  }, [progress, status.dataUpdatedAt]); // eslint-disable-line react-hooks/exhaustive-deps
  const busy = sync.isPending || status.data?.busy;
  const sources = status.data?.capabilities ?? [];
  const limitedSources = sources.filter((c) => c.status === "unavailable");
  const lastSuccess = status.data?.lastSuccess ? new Date(status.data.lastSuccess) : null;
  // Measured at the last status poll (every 10 seconds), so rendering stays pure.
  const staleMs = lastSuccess ? status.dataUpdatedAt - lastSuccess.getTime() : 0;
  const refreshedAt = lastSuccess ? timeOfDay(lastSuccess, timeZone) : null;
  const serviceError = status.isError || sync.isError;
  let health: Health;
  if (serviceError && !status.data) {
    health = {
      tone: "error",
      title: "Can't reach the analytics service",
      detail: "Showing stored data. Retrying automatically.",
    };
  } else if (status.data?.error) {
    health = {
      tone: "error",
      title: "Garmin sync failed",
      detail: refreshedAt
        ? `${status.data.error} Last successful refresh ${refreshedAt}.`
        : status.data.error,
    };
  } else if (status.data && !status.data.configured) {
    health = {
      tone: "warn",
      title: "Garmin is not connected",
      detail: "Add your Garmin credentials to start importing data.",
    };
  } else if (status.data && (!status.data.historyComplete || (busy && !lastSuccess))) {
    // History imports between syncs, so this shows whether or not a sync job is running. The text stays the same
    // while the import runs, so the live region is not announced on every poll; the bar carries the progress.
    const start = status.data.historyStart ? ` back to ${dateLabel(status.data.historyStart)}` : "";
    health = {
      tone: "busy",
      title: "Importing your Garmin history",
      detail: !lastSuccess
        ? `First import in progress${start}. You can use the dashboard meanwhile.`
        : `Importing history${start}.`,
      progress: status.data.historyComplete ? null : status.data.progress,
    };
  } else if (staleMs > 12 * 3600_000) {
    health = {
      tone: "warn",
      title: "Data may be out of date",
      detail: `Last refreshed ${refreshedAt}, over ${Math.floor(staleMs / 3600_000)} hours ago.`,
    };
  } else {
    health = null; /* Healthy: show nothing. */
  }
  const syncLabel = busy
    ? "Syncing…"
    : serviceError && !status.data
      ? "Offline"
      : status.data?.error
        ? "Sync failed"
        : status.data && !status.data.configured
          ? "Not connected"
          : "Sync now";
  return { status, sync, busy, health, syncLabel, limitedSources };
}

export function SyncButton({
  sync,
  healthId,
}: {
  sync: ReturnType<typeof useSync>;
  healthId: string;
}) {
  const { status, busy, health, syncLabel } = sync;
  const canSync = !!status.data?.configured;
  return (
    <Button
      variant="outline"
      className={health ? `sync-button health-${health.tone}` : "sync-button"}
      onClick={() => {
        if (canSync && !busy) sync.sync.mutate(false);
      }}
      disabled={!!busy}
      aria-disabled={!canSync}
      aria-describedby={health ? healthId : undefined}
    >
      {health && health.tone !== "busy" ? (
        <span className={`status-dot ${health.tone}`} />
      ) : (
        <RefreshCw size={14} className={busy ? "spin" : ""} />
      )}
      {syncLabel}
    </Button>
  );
}

export function SyncHealth({ sync, id }: { sync: ReturnType<typeof useSync>; id: string }) {
  const { health, limitedSources } = sync;
  return (
    <div className="sync-health" id={id} role="status">
      {health && (
        <>
          <strong>{health.title}.</strong> {health.detail}
          {limitedSources.length > 0 &&
            ` Unavailable from Garmin: ${limitedSources.map((source) => source.name).join(", ")}.`}
          <ImportProgress value={health.progress} label="Garmin history imported" />
        </>
      )}
    </div>
  );
}
