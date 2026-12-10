import { useQuery } from "@tanstack/react-query";
import { api, unwrap } from "@/lib/api";

// Shared by the page header and RunView, so React Query fetches the run once for both.
export function useRun(id: string | undefined) {
  return useQuery({
    queryKey: ["run", id],
    queryFn: () =>
      unwrap(api.GET("/api/activities/{id}", { params: { path: { id: Number(id) } } })),
    refetchInterval: 30000,
    enabled: id != null,
  });
}
