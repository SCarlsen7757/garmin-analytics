export const navViewTitles = {
  overview: "Overview",
  running: "Running",
  sleep: "Sleep",
  health: "Health",
  explorer: "Explorer",
  system: "System",
} as const;

export const runListId = "runs";

export function getViewTitle(page: string, activityId?: string): string {
  if (page === "running" && activityId) {
    return activityId === runListId ? "Your runs" : "Run details";
  }
  return Object.hasOwn(navViewTitles, page)
    ? navViewTitles[page as keyof typeof navViewTitles]
    : "Page not found";
}

/** Reads the dashboard view from a path, such as "/running/123" for run 123; anything else is not found. */
export function parseView(pathname: string): { page: string; activityId?: string } {
  const [page = "overview", activityId, ...rest] = pathname.split("/").filter(Boolean);
  if (rest.length) return { page: "not-found" };
  if (activityId === undefined)
    return Object.hasOwn(navViewTitles, page) ? { page } : { page: "not-found" };
  return page === "running" && (activityId === runListId || /^\d+$/.test(activityId))
    ? { page, activityId }
    : { page: "not-found" };
}
