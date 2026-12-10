"use client";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { startTransition, useId, useOptimistic, useState } from "react";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { CalendarDays, ChevronLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { api, unwrap, type Bucket } from "@/lib/api";
import { dateLabel, range, today } from "@/lib/dates";
import { timeOfDay } from "@/lib/format";
import { filterQuery, readFilters, type Filters as FilterState } from "@/lib/filters";
import { emptyDates, type Selection } from "@/lib/selection";
import { useTimeZoneConfig } from "@/lib/time-zone";
import { getViewTitle, parseView, runListId } from "@/lib/views";
import { useRun } from "@/features/running/use-run";
import { DashboardContext } from "./dashboard-context";
import { Filters } from "./filters";
import { RouteSketch } from "./route-sketch";
import { nav, Sidebar, useSidebar, type SidebarState } from "./sidebar";
import { SyncButton, SyncHealth, useSync } from "./sync";

function isCalendarDate(value: string) {
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}
// Sleep, Health and Explorer share their filters; Running and the run list share theirs.
function filterGroup(page: string) {
  return page === "running"
    ? "running"
    : ["sleep", "health", "explorer"].includes(page)
      ? "daily"
      : undefined;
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
  const pathname = usePathname();
  const { page, activityId } = parseView(pathname);
  // The URL updates in a transition; show new filters at once so typed dates are not reset.
  const [searchParams, setOptimisticParams] = useOptimistic<{ get(name: string): string | null }>(
    useSearchParams(),
  );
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
    enabled: page !== "system",
  });
  const current = nav.find((n) => n.id === page);
  // The URL holds the filters, so links, reloads and the back button keep them.
  const defaultBucket: Bucket = page === "running" ? "week" : "day";
  const filters = readFilters(searchParams, defaultBucket);
  const { preset, bucket } = filters;
  const query = filterQuery(filters, defaultBucket);
  const showsFilters =
    page !== "overview" && page !== "system" && !!current && (!activityId || isRunList);
  // Sidebar links return to each group's last filters.
  const group = filterGroup(page);
  const [remembered, setRemembered] = useState<Partial<Record<"running" | "daily", string>>>({});
  if (group && showsFilters && remembered[group] !== query)
    setRemembered({ ...remembered, [group]: query });
  function setFilters(next: Partial<FilterState>) {
    const text = filterQuery({ ...filters, ...next }, defaultBucket);
    startTransition(() => {
      setOptimisticParams(new URLSearchParams(text));
      window.history.replaceState(null, "", `${pathname}${text}`);
    });
  }
  const overviewToday = overview.data?.today;
  const rangeEnd =
    overviewToday ?? (overview.isError && !config.isPending ? today(timeZone) : undefined);
  const dates =
    preset === "custom"
      ? { from: filters.from, to: filters.to }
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
  // The sidebar's route print reads running data, so System, which reads none, has no print.
  const showRoutePrint = page !== "system";
  return (
    <div className={sidebar ? `app-shell sidebar-${sidebar}` : "app-shell"}>
      <a className="skip-link visually-hidden" href="#content">
        Skip to main content
      </a>
      <Sidebar
        page={page}
        queries={{
          running: remembered.running ?? "",
          sleep: remembered.daily ?? "",
          health: remembered.daily ?? "",
          explorer: remembered.daily ?? "",
        }}
        sidebarRef={sidebarRef}
        sidebarCollapsed={sidebarCollapsed}
        onToggle={toggleSidebar}
        sketch={<RouteSketch show={showRoutePrint} />}
      />
      <div className="workspace">
        <header className="topbar page-topbar" ref={topbarRef}>
          <div className="topbar-left">
            {runId ? (
              <>
                <Link
                  className="header-back"
                  href={`/running${remembered.running ?? ""}`}
                  aria-label="Running"
                  title="Running"
                >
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
          {showsFilters && (
            <Filters
              controlId={controlId}
              page={page}
              isRunList={isRunList}
              preset={preset}
              onPreset={(next) =>
                // A custom range starts from the dates on screen.
                setFilters(next === "custom" ? { preset: next, ...dates } : { preset: next })
              }
              dates={dates}
              onDates={setFilters}
              rangeEnd={rangeEnd}
              invalidStart={invalidStart}
              invalidEnd={invalidEnd}
              dateErrorId={dateErrorId}
              bucket={bucket}
              onBucket={(next) => setFilters({ bucket: next })}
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
                runsHref: `/running/${runListId}${query}`,
                runListBackHref: `/running${query}`,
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
