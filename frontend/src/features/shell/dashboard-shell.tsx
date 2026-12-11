"use client";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { startTransition, useId, useOptimistic, useState } from "react";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { ChevronLeft } from "lucide-react";
import { api, unwrap, type Bucket } from "@/lib/api";
import { dateLabel, range, today } from "@/lib/dates";
import { timeOfDay } from "@/lib/format";
import { filterQuery, readFilters, type Filters as FilterState } from "@/lib/filters";
import { emptyDates, type Selection } from "@/lib/selection";
import { useTimeZoneConfig } from "@/lib/time-zone";
import { getViewTitle, parseView, runListId } from "@/lib/views";
import { useRun } from "@/features/running/use-run";
import { DashboardContext } from "./dashboard-context";
import { RouteSketch } from "./route-sketch";
import { nav, Sidebar, useSidebar, type SidebarState } from "./sidebar";
import { BannerAnnouncer, StatusBanner } from "./status-banner";
import { useSync } from "./sync";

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

/** The sidebar, status banner and page title around every page. It lives in the layout, so its state survives navigation. */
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
  const { sidebar, sidebarCollapsed, sidebarRef, toggleSidebar } = useSidebar(initialSidebar);
  const config = useTimeZoneConfig();
  const timeZone = config.data?.timeZone;
  const overview = useQuery({
    queryKey: ["overview"],
    queryFn: () => unwrap(api.GET("/api/overview")),
    enabled: page !== "system",
  });
  const sync = useSync(page, timeZone, overview.isError);
  const { status, banner } = sync;
  const current = nav.find((n) => n.id === page);
  // The URL holds the filters, so links, reloads and the back button keep them.
  const defaultBucket: Bucket = page === "running" ? "week" : "day";
  const filters = readFilters(searchParams, defaultBucket);
  const { preset, bucket } = filters;
  const query = filterQuery(filters, defaultBucket);
  // Pages with date filters: every view but Overview, System and a single run.
  const hasFilters = page !== "overview" && page !== "system" && !!current && !runId;
  // Sidebar links return to each group's last filters.
  const group = filterGroup(page);
  const [remembered, setRemembered] = useState<Partial<Record<"running" | "daily", string>>>({});
  if (group && hasFilters && remembered[group] !== query)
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
  // Charts wait for a valid range, while the page and its date controls stay on screen to fix it.
  const selection: Selection = {
    ...(invalidStart || invalidEnd ? emptyDates : dates),
    bucket,
    comparison: "none",
  };
  const controlId = useId();
  const [overviewPeriod, setOverviewPeriod] = useState("fourWeeks");
  const bannerTitleId = `${controlId}-status-banner`;
  const runningHref = `/running${remembered.running ?? ""}`;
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
        <BannerAnnouncer banner={banner} />
        {/* A band across the top of the workspace, outside the page's width limit. */}
        {banner && (
          <StatusBanner
            banner={banner}
            titleId={bannerTitleId}
            onRetry={() => {
              status.refetch();
              if (overview.isError) overview.refetch();
            }}
            onSync={() => sync.sync.mutate(false)}
          />
        )}
        <main className="page-main" id="content" tabIndex={-1}>
          {/* The sidebar shows which page this is, so its title is for assistive technology only. A run's page
              shows its name and date, which the sidebar cannot. */}
          {runId ? (
            <div className="page-heading">
              <Link className="header-back" href={runningHref} aria-label="Running" title="Running">
                <ChevronLeft size={18} />
              </Link>
              <div className="page-heading-title">
                <h1 className="header-title">{activeRun.data?.activity.name ?? viewTitle}</h1>
                {activeRun.data && (
                  <p className="header-subtitle">
                    {dateLabel(activeRun.data.activity.date)} ·{" "}
                    {timeOfDay(activeRun.data.activity.startedAt, timeZone)}
                  </p>
                )}
              </div>
            </div>
          ) : (
            <h1 className="visually-hidden">{viewTitle}</h1>
          )}
          <DashboardContext
            value={{
              selection,
              end: overviewToday,
              earliest: overview.data?.earliestDate,
              overview: overview.data,
              overviewPeriod,
              setOverviewPeriod,
              range: {
                preset,
                ...dates,
                end: rangeEnd,
                invalidStart,
                invalidEnd,
                errorId: `${controlId}-range-error`,
                // A custom range starts from the dates on screen.
                setPreset: (next) =>
                  setFilters(next === "custom" ? { preset: next, ...dates } : { preset: next }),
                setDates: setFilters,
              },
              setBucket: (next) => setFilters({ bucket: next }),
              runsHref: `/running/${runListId}${query}`,
              runListBackHref: `/running${query}`,
              runningHref,
            }}
          >
            {children}
          </DashboardContext>
        </main>
      </div>
    </div>
  );
}
