"use client";
import { usePathname, useSearchParams } from "next/navigation";
import { startTransition, useId, useMemo, useOptimistic, useState } from "react";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { type Bucket } from "@/lib/api";
import { today } from "@/lib/dates";
import {
  filterGroup,
  filterQuery,
  overviewQuery,
  readFilters,
  readOverviewPeriod,
  resolveRange,
  type Filters as FilterState,
} from "@/lib/filters";
import { queries } from "@/lib/queries";
import { useTimeZoneConfig } from "@/lib/time-zone";
import { getViewTitle, parseView, runListId } from "@/lib/views";
import { DashboardContext, type DashboardState } from "./dashboard-context";
import { RouteSketch } from "./route-sketch";
import { nav, Sidebar, useSidebar, type SidebarState } from "./sidebar";
import { BannerAnnouncer, StatusBanner } from "./status-banner";
import { useSync } from "./sync";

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
  const isRunPage = page === "running" && !!activityId && activityId !== runListId;
  const { sidebar, sidebarCollapsed, sidebarRef, toggleSidebar } = useSidebar(initialSidebar);
  const config = useTimeZoneConfig();
  const timeZone = config.data?.timeZone;
  const overview = useQuery({ ...queries.overview(), enabled: page !== "system" });
  const sync = useSync(page, timeZone, overview.isError);
  const { status, banner } = sync;
  const current = nav.find((n) => n.id === page);
  // The URL holds the filters, so links, reloads and the back button keep them.
  const defaultBucket: Bucket = page === "running" ? "week" : "day";
  const filters = readFilters(searchParams, defaultBucket);
  const query = filterQuery(filters, defaultBucket);
  const overviewPeriod = readOverviewPeriod(searchParams);
  // Pages with date filters: every view but Overview, System and a single run.
  const hasFilters = page !== "overview" && page !== "system" && !!current && !isRunPage;
  // Sidebar links return to each group's last filters, and Overview to its last period.
  const group = page === "overview" ? "overview" : hasFilters ? filterGroup(page) : undefined;
  const groupQuery = page === "overview" ? overviewQuery(overviewPeriod) : query;
  const [remembered, setRemembered] = useState<
    Partial<Record<"running" | "daily" | "overview", string>>
  >({});
  if (group && remembered[group] !== groupQuery)
    setRemembered({ ...remembered, [group]: groupQuery });
  const overviewToday = overview.data?.today;
  const earliest = overview.data?.earliestDate;
  const rangeEnd =
    overviewToday ?? (overview.isError && !config.isPending ? today(timeZone) : undefined);
  const controlId = useId();
  const bannerTitleId = `${controlId}-status-banner`;
  const runningHref = `/running${remembered.running ?? ""}`;
  // The sidebar's route print reads running data, so System, which reads none, has no print.
  const showRoutePrint = page !== "system";
  // Built again only when what pages read changes, so the sync status polling does not re-render the page.
  const dashboard = useMemo<DashboardState>(() => {
    const filters = readFilters(new URLSearchParams(query), defaultBucket);
    const { dates, invalidStart, invalidEnd, valid } = resolveRange(filters, rangeEnd, earliest);
    const replaceQuery = (text: string) =>
      startTransition(() => {
        setOptimisticParams(new URLSearchParams(text));
        window.history.replaceState(null, "", `${pathname}${text}`);
      });
    const setFilters = (next: Partial<FilterState>) =>
      replaceQuery(filterQuery({ ...filters, ...next }, defaultBucket));
    return {
      selection: { ...valid, bucket: filters.bucket },
      end: overviewToday,
      earliest,
      overview: overview.data,
      overviewPeriod,
      setOverviewPeriod: (period) => replaceQuery(overviewQuery(period)),
      range: {
        preset: filters.preset,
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
      timeZone,
    };
  }, [
    query,
    defaultBucket,
    pathname,
    rangeEnd,
    earliest,
    overviewToday,
    overview.data,
    overviewPeriod,
    controlId,
    runningHref,
    timeZone,
    setOptimisticParams,
  ]);
  return (
    <div className={sidebar ? `app-shell sidebar-${sidebar}` : "app-shell"}>
      <a className="skip-link visually-hidden" href="#content">
        Skip to main content
      </a>
      <Sidebar
        page={page}
        queries={{
          overview: remembered.overview ?? "",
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
              shows its own heading with the run's name and date, which the sidebar cannot. */}
          {!isRunPage && <h1 className="visually-hidden">{viewTitle}</h1>}
          <DashboardContext value={dashboard}>{children}</DashboardContext>
        </main>
      </div>
    </div>
  );
}
