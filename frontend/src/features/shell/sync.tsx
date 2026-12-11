"use client";
import { useEffect, useRef } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { api, unwrap } from "@/lib/api";
import { deriveShellBanner } from "./sync-banner";

/** The Garmin sync status and the banner it raises, which is null while everything is healthy. */
export function useSync(page: string, timeZone: string | undefined, overviewFailed: boolean) {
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
  const onSystem = page === "system";
  const banner = onSystem
    ? null
    : deriveShellBanner({
        status: status.data,
        statusFailed: status.isError,
        syncRequestFailedAt: sync.isError ? sync.submittedAt : null,
        syncRequestManual: sync.variables === false,
        overviewFailed,
        busy: !!busy,
        checkedAt: status.dataUpdatedAt,
        timeZone,
      });
  const serviceError = status.isError || sync.isError;
  const syncLabel = busy
    ? "Syncing…"
    : serviceError && !status.data
      ? "Offline"
      : status.data?.error
        ? "Sync failed"
        : status.data && !status.data.configured
          ? "Not connected"
          : "Sync now";
  return { status, sync, busy, banner, syncLabel };
}

export function SyncButton({
  sync,
  describedBy,
}: {
  sync: ReturnType<typeof useSync>;
  /** The banner's title, which explains the button's state while one is shown. */
  describedBy: string;
}) {
  const { status, busy, banner, syncLabel } = sync;
  const canSync = !!status.data?.configured;
  const tone =
    banner && banner.severity !== "info" ? (banner.severity === "error" ? "error" : "warn") : null;
  return (
    <Button
      variant="outline"
      className={tone ? `sync-button health-${tone}` : "sync-button"}
      onClick={() => {
        if (canSync && !busy) sync.sync.mutate(false);
      }}
      disabled={!!busy}
      aria-disabled={!canSync}
      aria-describedby={banner ? describedBy : undefined}
    >
      {tone ? (
        <span className={`status-dot ${tone}`} />
      ) : (
        <RefreshCw size={14} className={busy ? "spin" : ""} />
      )}
      {syncLabel}
    </Button>
  );
}
