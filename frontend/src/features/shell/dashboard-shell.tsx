"use client";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useId, useState } from "react";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { CalendarDays, ChevronLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { api, unwrap, type Bucket } from "@/lib/api";
import { dateLabel, range, today } from "@/lib/dates";
import { timeOfDay } from "@/lib/format";
import { emptyDates, type Selection } from "@/lib/selection";
import { useTimeZoneConfig } from "@/lib/time-zone";
import { getViewTitle, parseView, runListId } from "@/lib/views";
import { useRun } from "@/features/running/use-run";
import { DashboardContext } from "./dashboard-context";
import { Filters } from "./filters";
import { nav, Sidebar, useSidebar, type SidebarState } from "./sidebar";
import { SyncButton, SyncHealth, useSync } from "./sync";

function isCalendarDate(value: string) {
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}
/** Carries the running date range between the Running page and the run list. */
function rangeQuery(preset: string, dates: { from: string; to: string }) {
  const query = new URLSearchParams({ range: preset });
  if (preset === "custom") {
    query.set("from", dates.from);
    query.set("to", dates.to);
  }
  return `?${query}`;
}

/** The sidebar, header and filters around every page. It lives in the layout, so its state survives navigation. */
export function DashboardShell({
  sidebar,
  children,
}: {
  sidebar?: SidebarState;
  children: React.ReactNode;
}) {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: { queries: { staleTime: 30000, retry: 1, refetchOnWindowFocus: false } },
      }),
  );
  return (
    <QueryClientProvider client={client}>
      <Shell sidebar={sidebar}>{children}</Shell>
    </QueryClientProvider>
  );
}

function Shell({
  sidebar: initialSidebar,
  children,
}: {
  sidebar?: SidebarState;
  children: React.ReactNode;
}) {
  const { page, activityId } = parseView(usePathname());
  const searchParams = useSearchParams();
  const viewTitle = getViewTitle(page, activityId);
  const isRunList = page === "running" && activityId === runListId;
  const runId = page === "running" && activityId && !isRunList ? activityId : undefined;
  const activeRun = useRun(runId);
  const { sidebar, sidebarCollapsed, sidebarRef, topbarRef, toggleSidebar } =
    useSidebar(initialSidebar);
  const config = useTimeZoneConfig();
  const timeZone = config.data?.timeZone;
  const sync = useSync(page, timeZone);
  const { status } = sync;
  const overview = useQuery({
    queryKey: ["overview"],
    queryFn: () => unwrap(api.GET("/api/overview")),
    refetchInterval: 30000,
    enabled: page !== "system",
  });
  const current = nav.find((n) => n.id === page);
  // Links to the Running page and the run list carry the running range.
  const [generalPreset, setGeneralPreset] = useState("quarter");
  const [runningPreset, setRunningPreset] = useState(() => searchParams.get("range") ?? "quarter");
  const preset = page === "running" ? runningPreset : generalPreset;
  const setPreset = page === "running" ? setRunningPreset : setGeneralPreset;
  const [custom, setCustom] = useState(() => ({
    from: (searchParams.get("range") && searchParams.get("from")) || "",
    to: (searchParams.get("range") && searchParams.get("to")) || "",
  }));
  const [runningBucket, setRunningBucket] = useState<Bucket>("week");
  const [dailyBucket, setDailyBucket] = useState<Bucket>("day");
  const bucket = page === "running" ? runningBucket : dailyBucket;
  const setBucket = page === "running" ? setRunningBucket : setDailyBucket;
  const overviewToday = overview.data?.today;
  const rangeEnd =
    overviewToday ?? (overview.isError && !config.isPending ? today(timeZone) : undefined);
  const dates =
    preset === "custom"
      ? custom
      : rangeEnd
        ? range(preset, rangeEnd, overview.data?.earliestDate)
        : emptyDates;
  const hasStart = isCalendarDate(dates.from);
  const hasEnd = isCalendarDate(dates.to);
  const datesReversed = hasStart && hasEnd && dates.from > dates.to;
  const invalidStart = preset === "custom" && (!hasStart || datesReversed);
  const invalidEnd = preset === "custom" && (!hasEnd || datesReversed);
  const invalidRange = invalidStart || invalidEnd;
  const selection: Selection = {
    ...(invalidRange ? emptyDates : dates),
    bucket,
    comparison: "none",
  };
  const controlId = useId();
  const dateErrorId = `${controlId}-range-error`;
  const [overviewPeriod, setOverviewPeriod] = useState("fourWeeks");
  const syncHealthId = `${controlId}-sync-health`;
  // Pages that read the selection wait for a valid range.
  const needsRange = !!current && page !== "system" && page !== "overview" && !runId;
  return (
    <div className={sidebar ? `app-shell sidebar-${sidebar}` : "app-shell"}>
      <a className="skip-link visually-hidden" href="#content">
        Skip to main content
      </a>
      <Sidebar
        page={page}
        sidebarRef={sidebarRef}
        sidebarCollapsed={sidebarCollapsed}
        onToggle={toggleSidebar}
      />
      <div className="workspace">
        <header className="topbar page-topbar" ref={topbarRef}>
          <div className="topbar-left">
            {runId ? (
              <>
                <Link className="header-back" href="/running" aria-label="Running" title="Running">
                  <ChevronLeft size={18} />
                </Link>
                <div className="header-title-group">
                  <h1 className="header-title">{activeRun.data?.activity.name ?? viewTitle}</h1>
                  {activeRun.data && (
                    <p className="header-subtitle">
                      {dateLabel(activeRun.data.activity.date)} ·{" "}
                      {timeOfDay(activeRun.data.activity.startedAt, timeZone)}
                    </p>
                  )}
                </div>
              </>
            ) : (
              <h1 className="header-title">{viewTitle}</h1>
            )}
          </div>
          {page !== "system" && current ? (
            <div className="dashboard-header-controls">
              {page === "overview" && (
                <div className="overview-period">
                  <label htmlFor={`${controlId}-overview-period`}>Overview period</label>
                  <select
                    id={`${controlId}-overview-period`}
                    value={overviewPeriod}
                    onChange={(e) => setOverviewPeriod(e.target.value)}
                  >
                    <option value="fourWeeks">Last 4 weeks</option>
                    <option value="quarter">Last 3 months</option>
                    <option value="year">Last year</option>
                  </select>
                </div>
              )}
              <SyncButton sync={sync} healthId={syncHealthId} />
            </div>
          ) : (
            <div className="topbar-right">
              <span className="desktop-date">
                <CalendarDays size={14} />
                {dateLabel(overview.data?.today ?? today(timeZone))}
              </span>
              <span className="avatar" aria-hidden="true">
                M
              </span>
            </div>
          )}
          {page !== "system" && current && <SyncHealth sync={sync} id={syncHealthId} />}
          {page !== "overview" && page !== "system" && current && (!activityId || isRunList) && (
            <Filters
              controlId={controlId}
              page={page}
              isRunList={isRunList}
              preset={preset}
              onPreset={setPreset}
              dates={dates}
              custom={custom}
              onCustom={setCustom}
              rangeEnd={rangeEnd}
              invalidStart={invalidStart}
              invalidEnd={invalidEnd}
              dateErrorId={dateErrorId}
              bucket={bucket}
              onBucket={setBucket}
            />
          )}
        </header>
        <main className="page-main" id="content" tabIndex={-1}>
          {page !== "system" &&
            (status.isError || overview.isError || sync.sync.isError || status.data?.error) && (
              <div role="alert" className="notice">
                {status.data?.error ??
                  "The analytics service could not be reached. Your stored data is safe, try again shortly."}
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    status.refetch();
                    overview.refetch();
                  }}
                >
                  Retry
                </Button>
              </div>
            )}
          {needsRange && invalidRange ? (
            <div className="notice" id={dateErrorId} role="alert">
              Choose a valid start and end date.
            </div>
          ) : (
            <DashboardContext
              value={{
                selection,
                end: overviewToday,
                earliest: overview.data?.earliestDate,
                overview: overview.data,
                overviewPeriod,
                runsHref: `/running/${runListId}${rangeQuery(preset, dates)}`,
                runListBackHref: `/running${rangeQuery(preset, dates)}`,
              }}
            >
              {children}
            </DashboardContext>
          )}
        </main>
      </div>
    </div>
  );
}
