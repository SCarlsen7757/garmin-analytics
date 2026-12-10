"use client";
import Link from "next/link";
import dynamic from "next/dynamic";
import { lazy, Suspense, useEffect, useId, useMemo, useRef, useState } from "react";
import {
  keepPreviousData,
  QueryClient,
  QueryClientProvider,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import {
  Activity,
  ArrowUpRight,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Footprints,
  Heart,
  LayoutDashboard,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  RefreshCw,
  SlidersHorizontal,
  TrendingUp,
  Server,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  api,
  unwrap,
  type Bucket,
  type Comparison,
  type DisplayKind,
  type Schema,
} from "@/lib/api";
import { dateLabel, range, today } from "@/lib/dates";
import {
  displayLabel,
  durationLabel,
  showsUnit,
  timeOfDay,
  valueLabel,
} from "@/lib/format";
import { ChartError } from "./echart";
import { useTimeZone, useTimeZoneConfig } from "@/lib/time-zone";
import { getViewTitle, navViewTitles, runListId } from "@/lib/views";
import type { ChartSeries, ChartType } from "./chart";
import { completeStacks } from "@/lib/chart-data";
import RunningCalendar from "./running-calendar";
import WeeklyStreak from "./weekly-streak";
import TerrainSummary from "./terrain";
import SystemPage from "./system-page";
import StatTrend from "./stat-trend";
const Chart = dynamic(() => import("./chart"), {
  ssr: false,
  loading: () => (
    <div className="chart-loading chart-placeholder" aria-busy="true">
      Preparing chart…
    </div>
  ),
});
const InsightCharts = lazy(() => import("./insight-charts"));
const ExplorerInsight = lazy(() =>
  import("./insight-charts").then((m) => ({ default: m.ExplorerInsight })),
);
function LoadingPanel({
  height = 280,
  wide = false,
  children = "Loading readings…",
}: {
  height?: number;
  wide?: boolean;
  children?: string;
}) {
  return (
    <div
      className={`panel loading-panel${wide ? " panel-wide" : ""}`}
      style={{ "--chart-height": `${height}px` } as React.CSSProperties}
      aria-busy="true"
    >
      <div className="chart-loading chart-placeholder">{children}</div>
    </div>
  );
}
const nav = [
  { id: "overview", name: navViewTitles.overview, icon: LayoutDashboard },
  { id: "running", name: navViewTitles.running, icon: Footprints },
  { id: "sleep", name: navViewTitles.sleep, icon: Moon },
  { id: "health", name: navViewTitles.health, icon: Heart },
  { id: "explorer", name: navViewTitles.explorer, icon: SlidersHorizontal },
  { id: "system", name: navViewTitles.system, icon: Server },
];
type Selection = { from: string; to: string; bucket: Bucket; comparison: Comparison };
type RangeParam = { preset: string; from: string; to: string };
type SidebarState = "collapsed" | "expanded";
type DashboardProps = {
  page: string;
  activityId?: string;
  range?: RangeParam;
  sidebar?: SidebarState;
};
const emptyDates = { from: "", to: "" };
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

export default function Dashboard(props: DashboardProps) {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: { queries: { staleTime: 30000, retry: 1, refetchOnWindowFocus: false } },
      }),
  );
  return (
    <QueryClientProvider client={client}>
      <Shell {...props} />
    </QueryClientProvider>
  );
}
function Shell({ page, activityId, range: initialRange, sidebar: initialSidebar }: DashboardProps) {
  const viewTitle = getViewTitle(page, activityId);
  const isRunList = page === "running" && activityId === runListId;
  const runId = page === "running" && activityId && !isRunList ? activityId : undefined;
  const activeRun = useRun(runId);
  const [sidebar, setSidebar] = useState(initialSidebar);
  const [defaultSidebarCollapsed, setDefaultSidebarCollapsed] = useState<boolean>();
  const sidebarRef = useRef<HTMLDivElement>(null);
  const topbarRef = useRef<HTMLElement>(null);
  const sidebarCollapsed = sidebar ? sidebar === "collapsed" : defaultSidebarCollapsed;
  // CSS controls the no-cookie layout. Read its state for the toggle.
  function isSidebarCollapsed(element: HTMLDivElement) {
    return getComputedStyle(element).getPropertyValue("--sidebar-collapsed").trim() === "1";
  }
  useEffect(() => {
    const sidebarElement = sidebarRef.current!;
    const topbar = topbarRef.current!;
    const root = document.documentElement;
    const observer = new ResizeObserver((entries) => {
      for (const { target } of entries) {
        if (target === sidebarElement) {
          setDefaultSidebarCollapsed(isSidebarCollapsed(sidebarElement));
        } else {
          root.style.setProperty("--topbar-height", `${topbar.getBoundingClientRect().height}px`);
        }
      }
    });
    observer.observe(sidebarElement, { box: "border-box" });
    observer.observe(topbar, { box: "border-box" });
    return () => {
      observer.disconnect();
      root.style.removeProperty("--topbar-height");
    };
  }, []);
  function toggleSidebar() {
    const next = isSidebarCollapsed(sidebarRef.current!) ? "expanded" : "collapsed";
    setSidebar(next);
    document.cookie = `sidebar=${next}; path=/; max-age=31536000; samesite=lax`;
  }
  const client = useQueryClient();
  const config = useTimeZoneConfig();
  const timeZone = config.data?.timeZone;
  const status = useQuery({
    queryKey: ["sync"],
    queryFn: () => unwrap(api.GET("/api/sync")),
    refetchInterval: 10000,
    enabled: page !== "system",
  });
  const overview = useQuery({
    queryKey: ["overview"],
    queryFn: () => unwrap(api.GET("/api/overview")),
    refetchInterval: 30000,
    enabled: page !== "system",
  });
  const sync = useMutation({
    mutationFn: (ifStale: boolean) => unwrap(api.POST("/api/sync", { body: { ifStale } })),
    onSuccess: () => client.invalidateQueries({ queryKey: ["sync"] }),
  });
  useEffect(() => {
    if (page !== "system") sync.mutate(true); /* System is read-only on opening. */
  }, [page]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (status.data?.lastSuccess) client.invalidateQueries({ queryKey: ["series"] });
  }, [status.data?.lastSuccess, client]);
  const current = nav.find((n) => n.id === page);
  const [generalPreset, setGeneralPreset] = useState("quarter");
  const [runningPreset, setRunningPreset] = useState(initialRange?.preset ?? "quarter");
  const preset = page === "running" ? runningPreset : generalPreset;
  const setPreset = page === "running" ? setRunningPreset : setGeneralPreset;
  const [custom, setCustom] = useState({
    from: initialRange?.from ?? "",
    to: initialRange?.to ?? "",
  });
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
  const selection: Selection = { ...(invalidRange ? emptyDates : dates), bucket, comparison: "none" };
  const controlId = useId();
  const dateErrorId = `${controlId}-range-error`;
  const dateError = (
    <div className="notice" id={dateErrorId} role="alert">
      Choose a valid start and end date.
    </div>
  );
  const busy = sync.isPending || status.data?.busy;
  const [overviewPeriod, setOverviewPeriod] = useState("fourWeeks");
  const sources = status.data?.capabilities ?? [];
  const limitedSources = sources.filter((c) => c.status === "unavailable");
  const lastSuccess = status.data?.lastSuccess ? new Date(status.data.lastSuccess) : null;
  // Measured at the last status poll (every 10 seconds), so rendering stays pure.
  const staleMs = lastSuccess ? status.dataUpdatedAt - lastSuccess.getTime() : 0;
  const refreshedAt = lastSuccess
    ? timeOfDay(lastSuccess, timeZone)
    : null;
  const serviceError = status.isError || sync.isError;
  let health: { tone: "busy" | "warn" | "error"; title: string; detail: string } | null;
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
  } else if (busy && (!lastSuccess || !status.data?.historyComplete)) {
    // The furthest-back date still being imported, across sources that page through dates.
    const backfillDate = status.data?.backfill
      .filter((b) => !b.complete && b.cursor)
      .map((b) => b.cursor!)
      .sort()[0];
    health = {
      tone: "busy",
      title: "Syncing with Garmin",
      detail: !lastSuccess
        ? "First import in progress. This can take a while."
        : backfillDate
          ? `Importing history back to ${backfillDate}.`
          : "Importing your history.",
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
  const canSync = !!status.data?.configured;
  const syncHealthId = `${controlId}-sync-health`;
  const syncButton = (
    <Button
      variant="outline"
      className={health ? `sync-button health-${health.tone}` : "sync-button"}
      onClick={() => {
        if (canSync && !busy) sync.mutate(false);
      }}
      disabled={!!busy}
      aria-disabled={!canSync}
      aria-describedby={health ? syncHealthId : undefined}
    >
      {health && health.tone !== "busy" ? (
        <span className={`status-dot ${health.tone}`} />
      ) : (
        <RefreshCw size={14} className={busy ? "spin" : ""} />
      )}
      {syncLabel}
    </Button>
  );
  const filters = (
    <search className="header-search">
      <div className="filter-bar">
        <div className="filter-control">
          <CalendarDays size={15} aria-hidden="true" />
          <label className="visually-hidden" htmlFor={`${controlId}-date-range`}>
            Date range
          </label>
          <select
            id={`${controlId}-date-range`}
            value={preset}
            onChange={(e) => {
              if (e.target.value === "custom") setCustom(dates);
              setPreset(e.target.value);
            }}
          >
            {[
              ["week", "This week"],
              ["lastWeek", "Last week"],
              ["fourWeeks", "Last 4 weeks"],
              ["quarter", "Last 3 months"],
              ["year", "Last year"],
              ["all", "All history"],
              ["custom", "Custom range"],
            ].map(([v, t]) => (
              <option key={v} value={v}>
                {t}
              </option>
            ))}
          </select>
        </div>
        {preset !== "custom" &&
          rangeEnd &&
          ["running", "sleep", "health"].includes(page) &&
          !isRunList && (
            <span className="filter-range">
              {dateLabel(dates.from)} – {dateLabel(dates.to)}
            </span>
          )}
        {preset === "custom" && (
          <>
            <label className="visually-hidden" htmlFor={`${controlId}-start-date`}>
              Start date
            </label>
            <input
              id={`${controlId}-start-date`}
              aria-invalid={invalidStart || undefined}
              aria-describedby={invalidStart ? dateErrorId : undefined}
              type="date"
              min="2000-01-01"
              max={dates.to || undefined}
              value={dates.from}
              onChange={(e) => setCustom({ ...custom, from: e.target.value })}
            />
            <span aria-hidden="true">to</span>
            <label className="visually-hidden" htmlFor={`${controlId}-end-date`}>
              End date
            </label>
            <input
              id={`${controlId}-end-date`}
              aria-invalid={invalidEnd || undefined}
              aria-describedby={invalidEnd ? dateErrorId : undefined}
              type="date"
              min={dates.from || undefined}
              max={rangeEnd}
              value={dates.to}
              onChange={(e) => setCustom({ ...custom, to: e.target.value })}
            />
          </>
        )}
        {!isRunList && (
          <div className="filter-control">
            <label htmlFor={`${controlId}-bucket`}>Group by</label>
            <select
              id={`${controlId}-bucket`}
              value={bucket}
              onChange={(e) => setBucket(e.target.value as Bucket)}
            >
              <option value="day">Day</option>
              <option value="week">Week</option>
              <option value="month">Month</option>
            </select>
          </div>
        )}
      </div>
    </search>
  );
  return (
    <div className={sidebar ? `app-shell sidebar-${sidebar}` : "app-shell"}>
      <a className="skip-link visually-hidden" href="#content">
        Skip to main content
      </a>
      <div className="sidebar" id="primary-sidebar" ref={sidebarRef}>
        <Link href="/" className="brand" aria-label="Overview">
          <span className="brand-mark">
            <Activity size={25} strokeWidth={2.4} />
          </span>
        </Link>
        <nav aria-label="Main">
          {nav.map((n) => (
            <Link
              key={n.id}
              className={`nav-item ${page === n.id ? "active" : ""}`}
              href={n.id === "overview" ? "/" : `/${n.id}`}
              aria-current={page === n.id ? "page" : undefined}
              title={n.name}
            >
              <n.icon size={19} />
              <span className="nav-label">{n.name}</span>
              {page === n.id && <span className="nav-dot" />}
            </Link>
          ))}
        </nav>
        <button
          type="button"
          className="nav-item sidebar-toggle"
          onClick={toggleSidebar}
          aria-label="Collapse sidebar"
          title="Collapse sidebar"
          aria-expanded={sidebarCollapsed === undefined ? undefined : !sidebarCollapsed}
          aria-controls="primary-sidebar"
        >
          <PanelLeftOpen className="sidebar-open-icon" size={19} />
          <PanelLeftClose className="sidebar-close-icon" size={19} />
          <span>Collapse</span>
        </button>
      </div>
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
              {syncButton}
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
          {page !== "system" && current && (
            <div className="sync-health" id={syncHealthId} role="status">
              {health && (
                <>
                  <strong>{health.title}.</strong> {health.detail}
                  {limitedSources.length > 0 &&
                    ` Unavailable from Garmin: ${limitedSources.map((source) => source.name).join(", ")}.`}
                </>
              )}
            </div>
          )}
          {page !== "overview" &&
            page !== "system" &&
            current &&
            (!activityId || isRunList) &&
            filters}
        </header>
        <main className="page-main" id="content" tabIndex={-1}>
          {page !== "system" &&
            (status.isError || overview.isError || sync.isError || status.data?.error) && (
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
          {!current ? (
            <div className="panel">
              This page doesn’t exist. <Link href="/">Return to overview</Link>
            </div>
          ) : page === "system" ? (
            <SystemPage />
          ) : page === "overview" ? (
            <Home overview={overview.data} period={overviewPeriod} />
          ) : runId ? (
            <RunView id={runId} />
          ) : invalidRange ? (
            dateError
          ) : isRunList ? (
            <RunList selection={selection} backHref={`/running${rangeQuery(preset, dates)}`} />
          ) : (
            <>
              {page === "explorer" ? (
                <Explorer selection={selection} />
              ) : (
                <MetricPage
                  page={page}
                  selection={selection}
                  end={overviewToday}
                  earliest={overview.data?.earliestDate}
                />
              )}
              {page === "running" && (
                <RunsLink
                  selection={selection}
                  href={`/running/${runListId}${rangeQuery(preset, dates)}`}
                />
              )}
            </>
          )}
        </main>
      </div>
    </div>
  );
}
function Stat({
  label,
  value,
  unit,
  display = "number",
  note,
  icon: Icon = Activity,
  tone = "green",
  trend,
}: {
  label: string;
  value?: number | null;
  unit: string;
  display?: DisplayKind;
  note?: string;
  icon?: typeof Activity;
  tone?: string;
  trend?: { metric: string; end?: string };
}) {
  return (
    <div className="stat-card">
      {trend && <StatTrend {...trend} tone={tone} />}
      <div className="stat-label">
        <span>{label}</span>
        <span className={`stat-icon ${tone}`}>
          <Icon size={17} />
        </span>
      </div>
      <div className="stat-value">
        {displayLabel(value, display, unit)}
        {showsUnit(display) && <small>{unit}</small>}
      </div>
      <div className="stat-note">{note ?? "No recent reading"}</div>
    </div>
  );
}
function Home({ overview, period }: { overview?: Schema<"Overview">; period: string }) {
  const latest = overview?.latest;
  const pointNote = (id: string) =>
    latest?.[id]?.date ? `Recorded ${dateLabel(latest[id].date)}` : "Waiting for Garmin data";
  const end = overview?.today;
  const dates = end ? range(period, end) : emptyDates;
  return (
    <div className="overview-tiles">
      {end ? (
        <TerrainSummary {...dates} />
      ) : (
        <div
          className="panel chart-loading chart-placeholder"
          style={{ "--chart-height": "325px" } as React.CSSProperties}
          aria-busy="true"
        >
          Loading running summary…
        </div>
      )}
      {end && <WeeklyStreak end={end} />}
      <div className="stat-grid">
        <Stat
          label="Latest sleep"
          trend={{ metric: "sleep", end }}
          value={latest?.sleep?.value}
          unit="h"
          display="hours"
          note={pointNote("sleep")}
          icon={Moon}
          tone="purple"
        />
        <Stat
          label="Resting heart rate"
          trend={{ metric: "restingHr", end }}
          value={latest?.restingHr?.value}
          unit="bpm"
          note={pointNote("restingHr")}
          icon={Heart}
          tone="rose"
        />
        <Stat
          label="Overnight HRV"
          trend={{ metric: "hrv", end }}
          value={latest?.hrv?.value}
          unit="ms"
          note={pointNote("hrv")}
          icon={Activity}
        />
        <Stat
          label="Running last 7 days"
          trend={{ metric: "distance", end }}
          value={overview?.last7DaysDistanceKm}
          unit="km"
          note={`${overview?.last7DaysRuns ?? 0} runs · ${displayLabel((overview?.last7DaysDurationSeconds ?? 0) / 3600, "hours")} on your feet`}
          icon={Footprints}
          tone="ochre"
        />
      </div>
      <div className="home-charts">
        <SeriesPanel
          title="Running distance"
          subtitle="Weekly total distance · selected period"
          ids="distance"
          selection={{ ...dates, bucket: "week", comparison: "none" }}
          type="bar"
          link="/running"
        />
      </div>
      <div className="two-col">
        <SeriesPanel
          title="Sleep duration"
          subtitle={period === "year" ? "Weekly mean sleep duration" : "Nightly sleep duration"}
          ids="sleep"
          selection={{ ...dates, bucket: period === "year" ? "week" : "day", comparison: "none" }}
          link="/sleep"
          type="bar"
        />
        <SeriesPanel
          title="Resting heart rate"
          subtitle={
            period === "year" ? "Weekly mean resting heart rate" : "Daily resting heart rate"
          }
          ids="restingHr"
          selection={{ ...dates, bucket: period === "year" ? "week" : "day", comparison: "none" }}
          link="/health"
        />
      </div>
    </div>
  );
}
function SeriesPanel({
  title,
  subtitle,
  ids,
  selection,
  type = "line",
  link,
  inverseValueAxis = false,
  linePresentation = "area",
  metricLabels,
  minutes = false,
  rolling = false,
  headingLevel = 2,
}: {
  // Defaults to the label of the charted metric.
  title?: string;
  subtitle?: string;
  ids: string;
  // Add a 7-day average over daily readings (ignored for week/month grouping).
  rolling?: boolean;
  selection: Selection;
  type?: ChartType;
  link?: string;
  inverseValueAxis?: boolean;
  linePresentation?: "area" | "plain";
  metricLabels?: Record<string, string>;
  minutes?: boolean;
  headingLevel?: 2 | 3;
}) {
  const Heading = headingLevel === 3 ? "h3" : "h2";
  const metrics = useMetrics();
  const heading = title ?? metrics.data?.find((m) => m.id === ids)?.label ?? "";
  // The backend adds the 7-day average, which needs daily readings on a line chart.
  const smooth = rolling && selection.bucket === "day" && type === "line";
  const result = useQuery({
    queryKey: ["series", ids, selection, smooth],
    enabled: !!selection.from && !!selection.to,
    queryFn: ({ signal }) =>
      unwrap(
        api.GET("/api/series", {
          signal,
          params: { query: { metrics: ids, ...selection, ...(smooth ? { rolling: 7 } : {}) } },
        }),
      ),
    // Keep the current chart on screen while a new period loads so it can animate across.
    placeholderData: keepPreviousData,
    refetchInterval: 60000,
  });
  const series = useMemo<ChartSeries[]>(
    () =>
      result.data?.series.flatMap((s) => [
        {
          name: metricLabels?.[s.metric.id] ?? s.metric.label,
          metricId: s.metric.id,
          unit: s.metric.unit,
          display: s.metric.displayKind,
          points: s.points,
        },
        ...(s.comparison.length
          ? [
              {
                name: `${metricLabels?.[s.metric.id] ?? s.metric.label} · comparison`,
                metricId: s.metric.id,
                unit: s.metric.unit,
                display: s.metric.displayKind,
                points: s.comparison,
                comparison: true,
              },
            ]
          : []),
      ]) ?? [],
    [result.data, metricLabels],
  );
  const chartSeries = useMemo(() => {
    const displayed = minutes
      ? series.map((s) =>
          s.display === "hours"
            ? {
                ...s,
                unit: "min",
                display: "number" as const,
                points: s.points.map((point) => ({
                  ...point,
                  value: point.value == null ? point.value : point.value * 60,
                })),
              }
            : s,
        )
      : series;
    if (smooth) {
      const sources = new Map(result.data?.series.map((s) => [s.metric.id, s]));
      return displayed.flatMap((s) => {
        const source = s.metricId ? sources.get(s.metricId) : undefined;
        if (s.comparison || !source) return [s];
        // Averages come in the metric's own unit, so scale them like the readings.
        const scale = minutes && source.metric.displayKind === "hours" ? 60 : 1;
        return [
          { ...s, raw: true },
          {
            ...s,
            name: `${s.name} · 7-day average`,
            points: source.rolling.map((p) => ({
              ...p,
              value: p.value == null ? p.value : p.value * scale,
            })),
          },
        ];
      });
    }
    return type === "stacked-bar" ? completeStacks(displayed) : displayed;
  }, [series, type, minutes, smooth, result.data]);
  return (
    <section className="panel chart-panel" aria-busy={result.isPending || result.isPlaceholderData}>
      <div className="panel-heading">
        <Heading>{heading}</Heading>
        {subtitle && <span>{subtitle}</span>}
        {link && (
          <Link className="icon-link" href={link} aria-label={`Explore ${heading}`}>
            <ArrowUpRight size={18} />
          </Link>
        )}
      </div>
      {result.isError ? (
        <ChartError onRetry={result.refetch} />
      ) : result.isPending ? (
        <div className="chart-loading chart-placeholder">Loading readings…</div>
      ) : (
        <Chart
          title={`${heading} chart`}
          series={chartSeries}
          type={type}
          inverseValueAxis={inverseValueAxis}
          linePresentation={rolling ? "plain" : linePresentation}
        />
      )}
      {selection.comparison !== "none" && result.data?.comparisonFrom && (
        <p className="chart-footnote">
          {type === "stacked-bar" ? "Lighter bars" : "Dashed"}:{" "}
          {dateLabel(result.data.comparisonFrom)} – {dateLabel(result.data.comparisonTo!)}. Periods
          aligned by bucket position, and edge buckets may be partial.
        </p>
      )}
    </section>
  );
}
const pageGroups: Record<
  string,
  {
    title: string;
    description: string;
    charts: {
      // Left out when the metric's own label is the title.
      title?: string;
      ids: string;
      type?: ChartType;
      daily?: boolean;
      minutes?: boolean;
      rolling?: boolean;
    }[];
  }[]
> = {
  sleep: [
    {
      title: "Sleep over time",
      description: "Sleep quantity and score, each on its own scale.",
      charts: [
        { ids: "sleep", type: "bar" },
        { ids: "sleepScore" },
      ],
    },
    {
      title: "Sleep composition",
      description: "Incomplete stage readings leave a blank bar.",
      charts: [
        { title: "Sleep stages", ids: "light,deep,rem", type: "stacked-bar", daily: true },
        { ids: "awake", type: "bar", daily: true, minutes: true },
      ],
    },
  ],
  health: [
    {
      title: "Recovery trends",
      description:
        "Daily readings are noisy, so the bold line is the 7-day average. Falling resting heart rate and rising HRV point to good recovery.",
      charts: [
        { ids: "restingHr", rolling: true },
        { ids: "hrv", rolling: true },
      ],
    },
    {
      title: "Stress & energy",
      description:
        "Average stress and peak Body Battery use separate 0–100 scales. Peak Body Battery mostly reflects the night before.",
      charts: [
        { ids: "stress", rolling: true },
        { title: "Peak Body Battery", ids: "bodyBattery", rolling: true },
      ],
    },
    {
      title: "Movement & weight",
      description:
        "Recorded steps and weight over the selected period. Weigh-ins fluctuate daily, so follow the 7-day average.",
      charts: [
        { ids: "steps", type: "bar" },
        { title: "Weight over time", ids: "weight", rolling: true },
      ],
    },
  ],
};
const runningMetricLabels = { distance: "Distance", pace: "Pace", runHr: "Heart rate" };

function measurementSubtitle(id: string, bucket: Bucket, rolling = false) {
  if (id === "light,deep,rem") return "";
  if (rolling && bucket === "day") return "Daily readings and 7-day average";
  const period = bucket === "day" ? "Daily" : bucket === "week" ? "Weekly" : "Monthly";
  if (id === "steps") return `${period} total steps`;
  if (bucket !== "day")
    return `${period} mean of ${id === "bodyBattery" ? "daily peaks" : "available observations"}`;
  return "";
}

function MetricPage({
  page,
  selection,
  end,
  earliest,
}: {
  page: string;
  selection: Selection;
  end?: string;
  earliest?: string | null;
}) {
  if (page === "running") {
    const period = { day: "Daily", week: "Weekly", month: "Monthly" }[selection.bucket] ?? "Period";
    return (
      <div className="running-charts">
        {end && <RunningCalendar end={end} earliest={earliest} />}
        <section aria-labelledby="running-volume-title" className="running-chart-group">
          <div className="running-group-heading">
            <h2 id="running-volume-title">Training volume</h2>
          </div>
          <div className="two-col">
            {[
              { title: "Distance", ids: "distance", subtitle: `${period} total distance` },
              { title: "Run frequency", ids: "runs", subtitle: `${period} number of runs` },
              { title: "Time on feet", ids: "duration", subtitle: `${period} total running time` },
              { title: "Elevation gain", ids: "elevation", subtitle: `${period} recorded ascent` },
            ].map((chart) => (
              <SeriesPanel
                key={chart.ids}
                {...chart}
                headingLevel={3}
                selection={selection}
                type="bar"
                metricLabels={runningMetricLabels}
              />
            ))}
          </div>
        </section>
        <section aria-labelledby="running-trends-title" className="running-chart-group">
          <div className="running-group-heading">
            <h2 id="running-trends-title">Pace & heart rate</h2>
            <p>
              Separate scales, the same dates. Terrain and the mix of easy and hard runs affect
              both.
            </p>
          </div>
          <div className="two-col">
            <SeriesPanel
              headingLevel={3}
              title="Average pace"
              metricLabels={runningMetricLabels}
              ids="pace"
              subtitle={`${period} distance-weighted pace · faster is higher`}
              selection={selection}
              inverseValueAxis
              linePresentation="area"
            />
            <SeriesPanel
              headingLevel={3}
              title="Average heart rate"
              metricLabels={runningMetricLabels}
              ids="runHr"
              subtitle={`${period} time-weighted heart rate`}
              selection={selection}
              linePresentation="area"
            />
          </div>
        </section>
        <section aria-labelledby="running-insights-title" className="running-chart-group">
          <div className="running-group-heading">
            <h2 id="running-insights-title">Individual runs</h2>
            <p>Each dot is one run in the selected period, regardless of the grouping above.</p>
          </div>
          <div className="two-col">
            <InsightGroup page="running" selection={selection} view="individual" />
          </div>
        </section>
        <section aria-labelledby="running-patterns-title" className="running-chart-group">
          <div className="running-group-heading">
            <h2 id="running-patterns-title">Running patterns</h2>
            <p>Weekday and start-time patterns across all runs in the selected date range.</p>
          </div>
          <div className="two-col">
            <InsightGroup page="running" selection={selection} view="patterns" />
          </div>
        </section>
      </div>
    );
  }
  return (
    <>
      {end && (page === "health" || page === "sleep") && (
        <RunningCalendar
          kind={page === "health" ? "walking" : "sleep"}
          end={end}
          earliest={earliest}
        />
      )}
      {pageGroups[page]?.map((group, index) => (
        <section
          key={group.title}
          aria-labelledby={`${page}-group-${index}`}
          className="running-chart-group"
        >
          <div className="running-group-heading">
            <h2 id={`${page}-group-${index}`}>{group.title}</h2>
            <p>{group.description}</p>
          </div>
          <div className="two-col">
            {group.charts.map(({ daily, ...chart }) => (
              <SeriesPanel
                key={chart.ids}
                {...chart}
                headingLevel={3}
                subtitle={measurementSubtitle(
                  chart.ids,
                  daily ? "day" : selection.bucket,
                  chart.rolling,
                )}
                selection={daily ? { ...selection, bucket: "day" } : selection}
              />
            ))}
          </div>
        </section>
      ))}
      <section aria-labelledby={`${page}-patterns-title`} className="running-chart-group">
        <div className="running-group-heading">
          <h2 id={`${page}-patterns-title`}>
            {page === "sleep" ? "Sleep patterns" : "Health patterns"}
          </h2>
          <p>
            {page === "sleep"
              ? "Schedule and duration across individual nights. Bedtime-to-wake spans can include awake time."
              : "Relationships and variation across daily readings, which do not establish cause."}
          </p>
        </div>
        <div className="two-col">
          <InsightGroup page={page} selection={selection} />
        </div>
      </section>
    </>
  );
}
function InsightGroup({
  page,
  selection,
  view,
}: {
  page: string;
  selection: Selection;
  view?: "individual" | "patterns";
}) {
  const heights =
    page === "sleep"
      ? [400, 400, 280, 280, 280]
      : page === "health"
        ? [280, 280, 280, 280, 280]
        : view === "individual"
          ? [280, 280, 280, 280]
          : [280, 280];
  const fallback = heights.map((height, index) => (
    <LoadingPanel key={index} height={height} wide={index === 4} />
  ));
  return (
    <Suspense fallback={fallback}>
      {selection.from && selection.to ? (
        <InsightCharts page={page} selection={selection} view={view} />
      ) : (
        fallback
      )}
    </Suspense>
  );
}
// The metric registry: labels, units and display kinds. It changes only with a new backend version.
function useMetrics() {
  return useQuery({
    queryKey: ["metrics"],
    queryFn: () => unwrap(api.GET("/api/metrics")),
    staleTime: Infinity,
  });
}
function Explorer({ selection }: { selection: Selection }) {
  const controlId = useId();
  const metrics = useMetrics();
  const [first, setFirst] = useState("sleep");
  const [second, setSecond] = useState("restingHr");
  const [type, setType] = useState<"auto" | "line" | "bar">("auto");
  const [view, setView] = useState<"trend" | "relationship" | "distribution">("trend");
  const selected = [first, ...(second && view !== "distribution" ? [second] : [])]
    .map((id) => metrics.data?.find((metric) => metric.id === id))
    .filter((metric): metric is Schema<"MetricDefinition"> => !!metric);
  return (
    <>
      <div className="panel explorer-controls">
        <div>
          <h2>Select measurements</h2>
          <p>
            {view === "trend"
              ? "Compare trends in separate plots with the same dates."
              : view === "relationship"
                ? "Pair two measurements from the same day."
                : "Explore the spread of daily readings for one measurement."}
          </p>
        </div>
        <div className="explorer-selectors">
          <div className="explorer-select">
            <label htmlFor={`${controlId}-view`}>View</label>
            <select
              id={`${controlId}-view`}
              value={view}
              onChange={(e) => setView(e.target.value as typeof view)}
            >
              <option value="trend">Trend</option>
              <option value="relationship">Relationship</option>
              <option value="distribution">Distribution</option>
            </select>
          </div>
          <div className="explorer-select">
            <label htmlFor={`${controlId}-first`}>First metric</label>
            <select
              id={`${controlId}-first`}
              value={first}
              onChange={(e) => {
                setFirst(e.target.value);
                if (second === e.target.value) setSecond("");
              }}
            >
              {metrics.data?.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>
          </div>
          {view !== "distribution" && (
            <>
              <span className="plus">+</span>
              <div className="explorer-select">
                <label htmlFor={`${controlId}-second`}>Second metric</label>
                <select
                  id={`${controlId}-second`}
                  value={second}
                  onChange={(e) => setSecond(e.target.value)}
                >
                  <option value="">None</option>
                  {metrics.data
                    ?.filter((m) => m.id !== first)
                    .map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.label}
                      </option>
                    ))}
                </select>
              </div>
            </>
          )}
          {view === "trend" && (
            <div className="explorer-select">
              <label htmlFor={`${controlId}-display`}>Display</label>
              <select
                id={`${controlId}-display`}
                value={type}
                onChange={(e) => setType(e.target.value as typeof type)}
              >
                <option value="auto">Automatic</option>
                <option value="line">Line chart</option>
                <option value="bar">Bar chart</option>
              </select>
            </div>
          )}
        </div>
      </div>
      <p className="muted-hint">
        {selection.from &&
          selection.to &&
          `${dateLabel(selection.from)} – ${dateLabel(selection.to)}`}
        {view !== "trend" ? " · Uses daily readings regardless of Group by." : ""}
      </p>
      {metrics.isError ? (
        <div className="notice" role="alert">
          Could not load measurements. <Button onClick={() => metrics.refetch()}>Retry</Button>
        </div>
      ) : metrics.isLoading ? (
        <div className={view === "trend" ? "two-col" : undefined}>
          <LoadingPanel>Loading measurements…</LoadingPanel>
          {view === "trend" && second && <LoadingPanel />}
        </div>
      ) : view === "trend" ? (
        <div className="two-col">
          {selected.map((metric) => (
            <SeriesPanel
              key={metric.id}
              title={metric.label}
              ids={metric.id}
              selection={selection}
              subtitle={`${selection.bucket === "day" ? "Daily" : selection.bucket === "week" ? "Weekly" : "Monthly"} ${metric.aggregation === "sum" ? "total" : metric.aggregation === "max" ? "maximum" : metric.aggregation === "weighted" ? "weighted average" : "mean of available observations"}`}
              type={
                type === "auto"
                  ? metric.aggregation === "sum" || metric.aggregation === "max"
                    ? "bar"
                    : "line"
                  : type
              }
              inverseValueAxis={metric.id === "pace"}
            />
          ))}
        </div>
      ) : view === "relationship" && selected.length < 2 ? (
        <div className="panel">Select a second measurement to explore a relationship.</div>
      ) : (
        <section aria-labelledby={`${controlId}-insight`}>
          <h2 className="visually-hidden" id={`${controlId}-insight`}>
            {view === "relationship" ? "Relationship" : "Distribution"}
          </h2>
          <Suspense fallback={<LoadingPanel />}>
            {selection.from && selection.to ? (
              <ExplorerInsight metrics={selected} view={view} selection={selection} />
            ) : (
              <LoadingPanel />
            )}
          </Suspense>
        </section>
      )}
      <p className="muted-hint">
        These are observations, not explanations of cause. Chart selections are temporary in this
        release.
      </p>
    </>
  );
}
function useRuns(selection: Selection, offset: number, limit: number) {
  return useQuery({
    queryKey: ["activities", selection.from, selection.to, offset, limit],
    enabled: !!selection.from && !!selection.to,
    queryFn: ({ signal }) =>
      unwrap(
        api.GET("/api/activities", {
          signal,
          params: { query: { from: selection.from, to: selection.to, sport: "running", offset, limit } },
        }),
      ),
  });
}
function RunsLink({ selection, href }: { selection: Selection; href: string }) {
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
const runListPageSize = 50;
function RunList({ selection, backHref }: { selection: Selection; backHref: string }) {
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
          {pagination}
        </div>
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
                    <td>
                      {timeOfDay(r.startedAt, timeZone)}
                    </td>
                    <td>{valueLabel(r.distanceKm, "km")} km</td>
                    <td>{displayLabel(r.durationSeconds / 3600, "hours")}</td>
                    <td>{displayLabel(r.pace, "pace")}</td>
                    <td>{valueLabel(r.averageHr, "bpm")}</td>
                    <td>{valueLabel(r.elevationM, "m")} m</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {runs.isPending && <div className="chart-loading chart-placeholder">Loading runs…</div>}
            {!runs.isPending && !runs.data?.items.length && (
              <div className="chart-empty">No runs in this period.</div>
            )}
          </div>
        )}
      </section>
    </>
  );
}
// Seconds per km faster (green) or slower (rose) than the run average, and a few seconds either way reads as even.
function PaceDiff({
  lapPace,
  averagePace,
}: {
  lapPace: number | null;
  averagePace: number | null | undefined;
}) {
  if (lapPace == null || averagePace == null) return <>—</>;
  const seconds = Math.round((lapPace - averagePace) * 60);
  const tone = Math.abs(seconds) < 3 ? "even" : seconds < 0 ? "faster" : "slower";
  const sign = seconds < 0 ? "−" : seconds > 0 ? "+" : "±";
  return (
    <span className={`pace-diff ${tone}`}>
      {sign}
      {displayLabel(Math.abs(seconds) / 60, "pace")}
    </span>
  );
}
// Shared by the page header and RunView, so React Query fetches the run once for both.
function useRun(id: string | undefined) {
  return useQuery({
    queryKey: ["run", id],
    queryFn: () =>
      unwrap(api.GET("/api/activities/{id}", { params: { path: { id: Number(id) } } })),
    refetchInterval: 30000,
    enabled: id != null,
  });
}
const runCharts = [
  { title: "Heart rate through your run", key: "heartRate", name: "Heart rate", unit: "bpm", display: "number" },
  { title: "Pace through your run", key: "pace", name: "Pace", unit: "min/km", display: "pace" },
  { title: "Elevation profile", key: "elevationM", name: "Elevation", unit: "m", display: "number" },
  { title: "Cadence through your run", key: "cadence", name: "Cadence", unit: "spm", display: "number" },
] as const;
function RunView({ id }: { id: string }) {
  const run = useRun(id);
  const captionId = useId();
  if (run.isError)
    return (
      <div className="notice">
        This run could not be loaded. <Link href="/running">Running</Link>
      </div>
    );
  const data = run.data;
  const r = data?.activity;
  const sampleSeries = (
    key: (typeof runCharts)[number]["key"],
    name: string,
    unit: string,
    display: DisplayKind,
  ): ChartSeries[] => [
    {
      name,
      metricId: key,
      unit,
      display,
      pointLabel: "Distance (km) or sample time (UTC)",
      points:
        data?.samples.map((s) => ({
          recordedAt: s.timestamp ?? data.activity.date,
          date:
            s.distanceKm != null
              ? `${s.distanceKm.toFixed(2)} km`
              : (s.timestamp ?? "").slice(11, 19),
          // Standing still records 0 spm, so show it as a gap rather than stretching the axis to zero.
          value: key === "cadence" && s.cadence === 0 ? null : s[key],
        })) ?? [],
    },
  ];
  const lapPace = (l: NonNullable<typeof data>["laps"][number]) =>
    l.distanceKm && l.durationSeconds != null ? l.durationSeconds / 60 / l.distanceKm : null;
  const lapPaceSeries: ChartSeries[] = [
    {
      name: "Lap pace",
      metricId: "pace",
      unit: "min/km",
      display: "pace",
      pointLabel: "Lap",
      points:
        data?.laps.map((l) => ({
          date: `Lap ${l.index}`,
          recordedAt: data.activity.date,
          value: lapPace(l),
        })) ?? [],
    },
  ];
  return (
    <>
      <div className="stat-grid">
        <Stat
          label="Distance"
          value={r?.distanceKm}
          unit="km"
          note="Recorded distance"
          icon={Footprints}
        />
        <Stat
          label="Time on feet"
          value={r && r.durationSeconds / 3600}
          unit="h"
          display="hours"
          note="Timer duration"
        />
        <Stat
          label="Average pace"
          value={r?.pace}
          unit="min/km"
          display="pace"
          note="Timer duration / distance"
          icon={TrendingUp}
        />
        <Stat
          label="Average heart rate"
          value={r?.averageHr}
          unit="bpm"
          note="Activity average"
          icon={Heart}
          tone="rose"
        />
      </div>
      {r && r.detailStatus !== "available" && (
        <div className="notice">
          {r.detailStatus === "pending"
            ? "Laps and samples are waiting for the background import."
            : "Detailed samples are unavailable for this activity’s source file."}
        </div>
      )}
      <div className="two-col" aria-busy={!data}>
        {runCharts.map(({ title, key, name, unit, display }, index) => (
          <section key={key} className="panel">
            <div className="panel-heading">
              <h2>{title}</h2>
            </div>
            {data ? (
              <Chart series={sampleSeries(key, name, unit, display)} />
            ) : (
              <div className="chart-loading chart-placeholder">{index === 0 && "Loading run…"}</div>
            )}
          </section>
        ))}
        <section
          className="panel panel-wide"
          style={{ "--chart-height": "240px" } as React.CSSProperties}
        >
          <div className="panel-heading">
            <h2>Laps</h2>
            {data && <span>{data.laps.length} recorded</span>}
          </div>
          {data ? (
            <Chart series={lapPaceSeries} type="bar" scaleValueAxis />
          ) : (
            <div className="chart-loading chart-placeholder" />
          )}
          {data && (
            <>
              <p className="chart-footnote">
                Diff compares each lap’s pace with the average for this run
                {r?.pace == null ? "." : ` (${displayLabel(r.pace, "pace")} /km).`}
              </p>
              <div
                className="table-scroll activity-table"
                tabIndex={0}
                role="region"
                aria-labelledby={captionId}
              >
                <table>
                  <caption className="visually-hidden" id={captionId}>
                    Run laps
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">Lap</th>
                      <th scope="col">Distance</th>
                      <th scope="col">Duration</th>
                      <th scope="col">Pace</th>
                      <th scope="col">Diff</th>
                      <th scope="col">HR</th>
                      <th scope="col">Cadence</th>
                      <th scope="col">Ascent</th>
                      <th scope="col">Descent</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.laps.map((l) => (
                      <tr key={l.index}>
                        <th scope="row">{l.index}</th>
                        <td>{valueLabel(l.distanceKm, "km")} km</td>
                        <td>{durationLabel(l.durationSeconds)}</td>
                        <td>{displayLabel(lapPace(l), "pace")}</td>
                        <td>
                          <PaceDiff lapPace={lapPace(l)} averagePace={data.activity.pace} />
                        </td>
                        <td>{valueLabel(l.averageHr, "bpm")}</td>
                        <td>
                          {l.averageCadence != null
                            ? `${valueLabel(l.averageCadence, "spm")} spm`
                            : "—"}
                        </td>
                        <td>{l.ascentM != null ? `${valueLabel(l.ascentM, "m")} m` : "—"}</td>
                        <td>{l.descentM != null ? `${valueLabel(l.descentM, "m")} m` : "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </section>
      </div>
      <p className="muted-hint">
        Charts show up to 2,000 sampled points for responsiveness. Original records are retained in
        PostgreSQL.
      </p>
    </>
  );
}
