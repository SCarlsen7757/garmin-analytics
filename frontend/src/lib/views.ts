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
