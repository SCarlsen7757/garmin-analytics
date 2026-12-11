import { describe, expect, it } from "vitest";
import type { Schema } from "@/lib/api";
import { deriveShellBanner, type BannerInput } from "./sync-banner";

const now = Date.parse("2026-12-10T12:00:00Z");
const hour = 3600_000;

function status(overrides: Partial<Schema<"SyncStatus">> = {}): Schema<"SyncStatus"> {
  return {
    configured: true,
    lastSuccess: new Date(now - hour).toISOString(),
    phase: "Idle",
    error: null,
    busy: false,
    historyComplete: true,
    historyStart: "2015-01-01",
    progress: null,
    backfill: [],
    capabilities: [],
    ...overrides,
  };
}

function input(overrides: Partial<BannerInput> = {}): BannerInput {
  return {
    status: status(),
    statusFailed: false,
    syncRequestFailedAt: null,
    syncRequestManual: false,
    overviewFailed: false,
    busy: false,
    checkedAt: now,
    timeZone: "UTC",
    ...overrides,
  };
}

describe("deriveShellBanner", () => {
  it("shows nothing while everything is healthy", () => {
    expect(deriveShellBanner(input())).toBeNull();
  });

  it("tolerates a status without capabilities", () => {
    const partial = { configured: false } as Schema<"SyncStatus">;
    expect(deriveShellBanner(input({ status: partial }))?.kind).toBe("not-connected");
  });

  it("shows nothing before the first status reading arrives", () => {
    expect(deriveShellBanner(input({ status: undefined }))).toBeNull();
  });

  it("reports an unreachable service without claiming data is on screen", () => {
    const banner = deriveShellBanner(input({ status: undefined, statusFailed: true }));
    expect(banner).toMatchObject({ kind: "unreachable", severity: "error", action: "retry" });
    expect(banner?.detail).not.toMatch(/stored|showing/i);
  });

  it("reports an interrupted connection ahead of the last known import", () => {
    const banner = deriveShellBanner(
      input({ status: status({ historyComplete: false, progress: 0.4 }), statusFailed: true }),
    );
    expect(banner).toMatchObject({ kind: "interrupted", severity: "error", action: "retry" });
  });

  it("clears the connection error once a poll succeeds again", () => {
    expect(deriveShellBanner(input({ statusFailed: false }))).toBeNull();
  });

  it("reports a failed sync job with the last refresh time and offers a new sync", () => {
    const banner = deriveShellBanner(
      input({ status: status({ error: "Garmin rejected the token." }) }),
    );
    expect(banner).toMatchObject({ kind: "sync-failed", severity: "error", action: "sync" });
    expect(banner?.detail).toBe("Garmin rejected the token. Last successful refresh 11:00.");
  });

  it("sends a failed sync to the System page while a job is busy", () => {
    const banner = deriveShellBanner(
      input({ status: status({ error: "Timed out." }), busy: true }),
    );
    expect(banner?.action).toBe("view-system");
  });

  it("puts a failed sync job ahead of a missing Garmin connection", () => {
    const banner = deriveShellBanner(
      input({ status: status({ error: "Failed.", configured: false }) }),
    );
    expect(banner?.kind).toBe("sync-failed");
  });

  it("reports a failed sync request while the status is readable", () => {
    const manual = deriveShellBanner(
      input({ syncRequestFailedAt: now - 1000, syncRequestManual: true }),
    );
    expect(manual).toMatchObject({ kind: "request-failed", severity: "error", action: "sync" });
    const automatic = deriveShellBanner(input({ syncRequestFailedAt: now - 1000 }));
    expect(automatic?.detail).toMatch(/automatic/);
    expect(manual?.detail).not.toBe(automatic?.detail);
  });

  it("forgets a failed sync request once a later sync succeeds", () => {
    expect(deriveShellBanner(input({ syncRequestFailedAt: now - 2 * hour }))).toBeNull();
  });

  it("reports a failed overview", () => {
    expect(deriveShellBanner(input({ overviewFailed: true }))).toMatchObject({
      kind: "overview-failed",
      severity: "error",
      action: "retry",
    });
  });

  it("warns when Garmin is not connected", () => {
    expect(deriveShellBanner(input({ status: status({ configured: false }) }))).toMatchObject({
      kind: "not-connected",
      severity: "warning",
      action: "view-system",
    });
  });

  it("shows the import between sync jobs, with unavailable sources only", () => {
    const banner = deriveShellBanner(
      input({
        status: status({
          historyComplete: false,
          progress: 0.426,
          capabilities: [
            { name: "hrv", status: "available", checkedAt: "2026-12-10T10:00:00Z" },
            { name: "sleep", status: "available-no-data", checkedAt: "2026-12-10T10:00:00Z" },
            { name: "weight", status: "unavailable", checkedAt: "2026-12-10T10:00:00Z" },
          ],
        }),
      }),
    );
    expect(banner).toMatchObject({
      kind: "importing",
      severity: "info",
      detail: "Importing history back to 1 Jan 2015.",
      progress: 0.426,
      limitedSources: ["weight"],
    });
    expect(banner?.action).toBeUndefined();
  });

  it("keeps a progress of zero and omits a missing one", () => {
    const zero = deriveShellBanner(
      input({ status: status({ historyComplete: false, progress: 0 }) }),
    );
    expect(zero?.progress).toBe(0);
    const missing = deriveShellBanner(
      input({ status: status({ historyComplete: false, progress: null }) }),
    );
    expect(missing?.progress).toBeNull();
  });

  it("describes the first import", () => {
    const banner = deriveShellBanner(
      input({ status: status({ lastSuccess: null, historyComplete: false }), busy: true }),
    );
    expect(banner?.detail).toBe(
      "First import in progress back to 1 Jan 2015. You can use the dashboard meanwhile.",
    );
  });

  it("warns about stale data only after more than twelve hours", () => {
    const at = (age: number) =>
      deriveShellBanner(
        input({ status: status({ lastSuccess: new Date(now - age).toISOString() }) }),
      );
    expect(at(12 * hour)).toBeNull();
    // No other control on the page starts a sync, so the banner offers one.
    expect(at(12 * hour + 1000)).toMatchObject({
      kind: "stale",
      severity: "warning",
      action: "sync",
    });
    expect(at(13 * hour)?.detail).toBe("Last refreshed 23:00, over 13 hours ago.");
    const syncing = deriveShellBanner(
      input({
        status: status({ lastSuccess: new Date(now - 13 * hour).toISOString() }),
        busy: true,
      }),
    );
    expect(syncing).toMatchObject({ kind: "stale" });
    expect(syncing?.action).toBeUndefined();
  });
});
