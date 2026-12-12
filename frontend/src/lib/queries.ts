import { mutationOptions, queryOptions, type QueryClient } from "@tanstack/react-query";
import type { paths } from "./api.generated";
import { api, unwrap } from "./api";

type Query<P extends keyof paths> = paths[P] extends { get: { parameters: { query?: infer Q } } }
  ? NonNullable<Q>
  : never;
export type SeriesQuery = Query<"/api/series">;
export type ActivitiesQuery = Query<"/api/activities">;
export type ExplorerInsightsQuery = Query<"/api/insights/explorer">;
export type DateRange = { from: string; to: string };

declare module "@tanstack/react-query" {
  interface Register {
    queryMeta: {
      // Not refreshed when a sync brings new data: it is not Garmin data, or it polls for itself.
      notGarminData?: true;
    };
  }
}
const notGarminData = { notGarminData: true } as const;

/** Every query of the application API, keyed by its endpoint and parameters. */
export const queries = {
  config: () =>
    queryOptions({
      queryKey: ["/api/config"],
      queryFn: ({ signal }) => unwrap(api.GET("/api/config", { signal })),
      staleTime: Infinity,
      meta: notGarminData,
    }),
  // The metric registry: labels, units and display kinds. It changes only with a new backend version.
  metrics: () =>
    queryOptions({
      queryKey: ["/api/metrics"],
      queryFn: ({ signal }) => unwrap(api.GET("/api/metrics", { signal })),
      staleTime: Infinity,
      meta: notGarminData,
    }),
  sync: () =>
    queryOptions({
      queryKey: ["/api/sync"],
      queryFn: ({ signal }) => unwrap(api.GET("/api/sync", { signal })),
      refetchInterval: 10_000,
      meta: notGarminData,
    }),
  system: () =>
    queryOptions({
      queryKey: ["/api/system"],
      queryFn: ({ signal }) => unwrap(api.GET("/api/system", { signal })),
      refetchInterval: 5_000,
      meta: notGarminData,
    }),
  overview: () =>
    queryOptions({
      queryKey: ["/api/overview"],
      queryFn: ({ signal }) => unwrap(api.GET("/api/overview", { signal })),
    }),
  series: (query: SeriesQuery) =>
    queryOptions({
      queryKey: ["/api/series", query],
      queryFn: ({ signal }) => unwrap(api.GET("/api/series", { signal, params: { query } })),
    }),
  activities: (query: ActivitiesQuery) =>
    queryOptions({
      queryKey: ["/api/activities", query],
      queryFn: ({ signal }) => unwrap(api.GET("/api/activities", { signal, params: { query } })),
    }),
  activity: (id: number) =>
    queryOptions({
      queryKey: ["/api/activities/{id}", id],
      queryFn: ({ signal }) =>
        unwrap(api.GET("/api/activities/{id}", { signal, params: { path: { id } } })),
    }),
  routes: (limit: number) =>
    queryOptions({
      queryKey: ["/api/routes", limit],
      queryFn: ({ signal }) =>
        unwrap(api.GET("/api/routes", { signal, params: { query: { limit } } })),
    }),
  runningInsights: (query: DateRange) =>
    queryOptions({
      queryKey: ["/api/insights/running", query],
      queryFn: ({ signal }) =>
        unwrap(api.GET("/api/insights/running", { signal, params: { query } })),
    }),
  streak: (weeks: number) =>
    queryOptions({
      queryKey: ["/api/insights/streak", weeks],
      queryFn: ({ signal }) =>
        unwrap(api.GET("/api/insights/streak", { signal, params: { query: { weeks } } })),
    }),
  sleepInsights: (query: DateRange) =>
    queryOptions({
      queryKey: ["/api/insights/sleep", query],
      queryFn: ({ signal }) =>
        unwrap(api.GET("/api/insights/sleep", { signal, params: { query } })),
    }),
  healthInsights: (query: DateRange) =>
    queryOptions({
      queryKey: ["/api/insights/health", query],
      queryFn: ({ signal }) =>
        unwrap(api.GET("/api/insights/health", { signal, params: { query } })),
    }),
  explorerInsights: (query: ExplorerInsightsQuery) =>
    queryOptions({
      queryKey: ["/api/insights/explorer", query],
      queryFn: ({ signal }) =>
        unwrap(api.GET("/api/insights/explorer", { signal, params: { query } })),
    }),
};

/** Asks for a Garmin sync; `ifStale` skips it when the last one is recent. */
export const requestSync = (client: QueryClient) =>
  mutationOptions({
    mutationKey: ["/api/sync"],
    mutationFn: (ifStale: boolean) => unwrap(api.POST("/api/sync", { body: { ifStale } })),
    onSettled: () => client.invalidateQueries({ queryKey: queries.sync().queryKey }),
  });

/** Refreshes the Garmin data on screen after a sync or import brought more. */
export const refreshGarminData = (client: QueryClient) =>
  client.invalidateQueries({ predicate: (query) => !query.meta?.notGarminData });
