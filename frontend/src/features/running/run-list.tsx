"use client";
import { useDashboard } from "@/features/shell/dashboard-context";
import Link from "next/link";
import { useId, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, Footprints } from "lucide-react";
import { Button } from "@/components/ui/button";
import { api, unwrap } from "@/lib/api";
import { dateLabel } from "@/lib/dates";
import { displayLabel, timeOfDay, valueLabel } from "@/lib/format";
import { useTimeZone } from "@/lib/time-zone";
import type { Selection } from "@/lib/selection";
import { RangeControl, WhenRangeValid } from "@/components/date-controls";

export function useRuns(selection: Selection, offset: number, limit: number) {
  return useQuery({
    queryKey: ["activities", selection.from, selection.to, offset, limit],
    enabled: !!selection.from && !!selection.to,
    queryFn: ({ signal }) =>
      unwrap(
        api.GET("/api/activities", {
          signal,
          params: {
            query: { from: selection.from, to: selection.to, sport: "running", offset, limit },
          },
        }),
      ),
  });
}
export function RunsLink({ selection, href }: { selection: Selection; href: string }) {
  const runs = useRuns(selection, 0, 1);
  return (
    <Link href={href} className="panel runs-link">
      <span className="stat-icon ochre">
        <Footprints size={19} />
      </span>
      <div className="runs-link-text">
        <h2>Your runs</h2>
        <p>
          {runs.isError
            ? "Open the full activity list"
            : runs.isPending
              ? "Loading runs…"
              : `${runs.data?.total ?? 0} activities in this period`}
        </p>
      </div>
      <span className="runs-link-cta">
        View all runs <ChevronRight size={15} />
      </span>
    </Link>
  );
}
export const runListPageSize = 50;
export function RunList({ selection, backHref }: { selection: Selection; backHref: string }) {
  const timeZone = useTimeZone();
  const captionId = useId();
  // Return to the first page when the period changes, without a reset effect.
  const range = `${selection.from}/${selection.to}`;
  const [paging, setPaging] = useState({ range, offset: 0 });
  const offset = paging.range === range ? paging.offset : 0;
  const setOffset = (next: number) => setPaging({ range, offset: next });
  const runs = useRuns(selection, offset, runListPageSize);
  const total = runs.data?.total ?? 0;
  const previousDisabled = offset === 0;
  const nextDisabled = offset + runListPageSize >= total;
  const pagination = (
    <div className="pagination">
      <span role="status">
        {runs.isPending
          ? "Loading runs…"
          : total
            ? `${offset + 1}–${Math.min(offset + runListPageSize, total)} of ${total}`
            : "0 runs"}
      </span>
      <Button
        variant="ghost"
        size="sm"
        aria-disabled={previousDisabled}
        onClick={() => {
          if (!previousDisabled) setOffset(Math.max(0, offset - runListPageSize));
        }}
      >
        <ChevronLeft size={14} />
        Previous
      </Button>
      <Button
        variant="ghost"
        size="sm"
        aria-disabled={nextDisabled}
        onClick={() => {
          if (!nextDisabled) setOffset(offset + runListPageSize);
        }}
      >
        Next
        <ChevronRight size={14} />
      </Button>
    </div>
  );
  return (
    <>
      <Link className="text-link" href={backHref}>
        <ChevronLeft size={15} />
        Running
      </Link>
      <section className="panel activities run-list">
        <div className="panel-heading">
          <div>
            <h2>All runs</h2>
            {selection.from && selection.to && (
              <p>
                {total} activities · {dateLabel(selection.from)} – {dateLabel(selection.to)}
              </p>
            )}
          </div>
          {/* The count above already names the dates. */}
          <RangeControl showSpan={false} />
          <WhenRangeValid>{pagination}</WhenRangeValid>
        </div>
        <WhenRangeValid>
          {runs.isError ? (
            <div role="alert">
              Could not load runs.{" "}
              <Button variant="outline" onClick={() => runs.refetch()}>
                Retry
              </Button>
            </div>
          ) : (
            <div
              className="table-scroll activity-table"
              tabIndex={0}
              role="region"
              aria-labelledby={captionId}
              aria-busy={runs.isPending}
            >
              <table>
                <caption className="visually-hidden" id={captionId}>
                  Running activities
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Activity</th>
                    <th scope="col">Date</th>
                    <th scope="col">Start</th>
                    <th scope="col">Distance</th>
                    <th scope="col">Duration</th>
                    <th scope="col">Pace /km</th>
                    <th scope="col">Avg HR</th>
                    <th scope="col">Elevation</th>
                  </tr>
                </thead>
                <tbody>
                  {runs.data?.items.map((r) => (
                    <tr key={r.id}>
                      <th scope="row">
                        <Link href={`/running/${r.id}`}>{r.name}</Link>
                      </th>
                      <td>{dateLabel(r.date)}</td>
                      <td>{timeOfDay(r.startedAt, timeZone)}</td>
                      <td>{valueLabel(r.distanceKm, "km")} km</td>
                      <td>{displayLabel(r.durationSeconds / 3600, "hours")}</td>
                      <td>{displayLabel(r.pace, "pace")}</td>
                      <td>{valueLabel(r.averageHr, "bpm")}</td>
                      <td>{valueLabel(r.elevationM, "m")} m</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {runs.isPending && (
                <div className="chart-loading chart-placeholder">Loading runs…</div>
              )}
              {!runs.isPending && !runs.data?.items.length && (
                <div className="chart-empty">No runs in this period.</div>
              )}
            </div>
          )}
        </WhenRangeValid>
      </section>
    </>
  );
}

export function RunListPage() {
  const { selection, runListBackHref } = useDashboard();
  return <RunList selection={selection} backHref={runListBackHref} />;
}
