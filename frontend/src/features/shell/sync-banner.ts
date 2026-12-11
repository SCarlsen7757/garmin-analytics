import type { Schema } from "@/lib/api";
import { dateLabel } from "@/lib/dates";
import { timeOfDay } from "@/lib/format";

export type BannerSeverity = "info" | "warning" | "error";
/** What the banner offers: retry the failed reads, start a sync, or open the System page. */
export type BannerAction = "retry" | "sync" | "view-system";
export type BannerKind =
  | "unreachable"
  | "interrupted"
  | "sync-failed"
  | "request-failed"
  | "overview-failed"
  | "not-connected"
  | "importing"
  | "stale";

export type ShellBanner = {
  /** Stable while the condition lasts, so assistive technology announces each condition once. */
  kind: BannerKind;
  severity: BannerSeverity;
  title: string;
  detail: string;
  action?: BannerAction;
  /** The share of history imported, shown as a bar while an import runs. */
  progress?: number | null;
  /** Garmin sources that deny access, named next to the message. */
  limitedSources: string[];
};

export type BannerInput = {
  status: Schema<"SyncStatus"> | undefined;
  /** The latest status poll failed; `status` may still hold the last good reading. */
  statusFailed: boolean;
  /** When the last sync request was sent, if it failed. */
  syncRequestFailedAt: number | null;
  /** Whether that failed request was one the user asked for, rather than the automatic one on navigation. */
  syncRequestManual: boolean;
  overviewFailed: boolean;
  /** A sync job is running or being requested. */
  busy: boolean;
  /** When the status was last read, so the age of the data is measured at a poll and rendering stays pure. */
  checkedAt: number;
  timeZone: string | undefined;
};

const staleAfterMs = 12 * 3600_000;

/**
 * The single message the dashboard shows above each page about the service, Garmin and the import, or null while
 * everything is healthy. Errors come first, then what needs the user's attention, then information.
 */
export function deriveShellBanner(input: BannerInput): ShellBanner | null {
  const { status, busy, timeZone } = input;
  // A partial status, as from an older backend, may omit the capabilities.
  const limitedSources = (status?.capabilities ?? [])
    .filter((c) => c.status === "unavailable")
    .map((c) => c.name);
  const lastSuccess = status?.lastSuccess ? new Date(status.lastSuccess) : null;
  const refreshedAt = lastSuccess ? timeOfDay(lastSuccess, timeZone) : null;
  const canSync = !!status?.configured && !busy;
  const syncAction: BannerAction = canSync ? "sync" : "view-system";
  const banner = (value: Omit<ShellBanner, "limitedSources">): ShellBanner => ({
    ...value,
    limitedSources,
  });

  if (input.statusFailed) {
    return status
      ? banner({
          kind: "interrupted",
          severity: "error",
          title: "Connection to the analytics service interrupted",
          detail: "Showing the last known status. Retrying automatically.",
          action: "retry",
        })
      : banner({
          kind: "unreachable",
          severity: "error",
          title: "Can't reach the analytics service",
          detail: "Retrying automatically.",
          action: "retry",
        });
  }
  if (status?.error) {
    return banner({
      kind: "sync-failed",
      severity: "error",
      title: "Garmin sync failed",
      detail: refreshedAt
        ? `${status.error} Last successful refresh ${refreshedAt}.`
        : status.error,
      action: syncAction,
    });
  }
  // A sync that has finished since the failed request makes that failure history.
  if (
    input.syncRequestFailedAt !== null &&
    !(lastSuccess && lastSuccess.getTime() > input.syncRequestFailedAt)
  ) {
    return banner({
      kind: "request-failed",
      severity: "error",
      title: "Couldn't start a Garmin sync",
      detail: input.syncRequestManual
        ? "The analytics service did not accept the sync request."
        : "The automatic refresh could not be started.",
      action: syncAction,
    });
  }
  if (input.overviewFailed) {
    return banner({
      kind: "overview-failed",
      severity: "error",
      title: "Dashboard data could not be loaded",
      detail: "Some figures may be missing. Your stored data is safe.",
      action: "retry",
    });
  }
  if (!status) return null;
  if (!status.configured) {
    return banner({
      kind: "not-connected",
      severity: "warning",
      title: "Garmin is not connected",
      detail: "Add your Garmin API key to start importing data.",
      action: "view-system",
    });
  }
  if (!status.historyComplete || (busy && !lastSuccess)) {
    // History imports between syncs, so this shows whether or not a sync job is running.
    const start = status.historyStart ? ` back to ${dateLabel(status.historyStart)}` : "";
    return banner({
      kind: "importing",
      severity: "info",
      title: "Importing your Garmin history",
      detail: !lastSuccess
        ? `First import in progress${start}. You can use the dashboard meanwhile.`
        : `Importing history${start}.`,
      progress: status.historyComplete ? null : status.progress,
    });
  }
  if (lastSuccess && input.checkedAt - lastSuccess.getTime() > staleAfterMs) {
    const hours = Math.floor((input.checkedAt - lastSuccess.getTime()) / 3600_000);
    return banner({
      kind: "stale",
      severity: "warning",
      title: "Data may be out of date",
      detail: `Last refreshed ${refreshedAt}, over ${hours} hours ago.`,
      // A running sync is already the fix, so the band offers nothing until it finishes.
      action: busy ? undefined : syncAction,
    });
  }
  return null;
}
