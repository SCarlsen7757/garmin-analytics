"use client";
import { useEffect, useEffectEvent, useRef } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { queries, refreshGarminData, requestSync } from "@/lib/queries";
import { deriveShellBanner } from "./sync-banner";

/** The Garmin sync status and the banner it raises, which is null while everything is healthy. */
export function useSync(page: string, timeZone: string | undefined, overviewFailed: boolean) {
  const client = useQueryClient();
  const status = useQuery({ ...queries.sync(), enabled: page !== "system" });
  const sync = useMutation(requestSync(client));
  const syncIfStale = useEffectEvent(() => sync.mutate(true));
  useEffect(() => {
    if (page !== "system") syncIfStale(); /* System is read-only on opening. */
  }, [page]);
  // Data queries do not poll. They refresh when new data has arrived, as the sync status shows.
  const refreshData = useEffectEvent(() => refreshGarminData(client));
  // A finished sync brings new data. The first reading only records the time.
  const lastSuccessSeen = useRef(status.data?.lastSuccess);
  useEffect(() => {
    const value = status.data?.lastSuccess;
    if (!value) return;
    if (lastSuccessSeen.current && lastSuccessSeen.current !== value) refreshData();
    lastSuccessSeen.current = value;
  }, [status.data?.lastSuccess]);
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
  }, [progress, status.dataUpdatedAt]);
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
  return { status, sync, banner };
}
