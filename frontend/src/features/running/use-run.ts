import { useQuery } from "@tanstack/react-query";
import { queries } from "@/lib/queries";

// Shared by the page header and RunView, so React Query fetches the run once for both.
export function useRun(id: string | undefined) {
  return useQuery({
    ...queries.activity(Number(id)),
    // Laps and samples arrive with the background import, so check again while they are pending.
    refetchInterval: (query) =>
      query.state.data?.activity.detailStatus === "pending" ? 30000 : false,
    enabled: id != null,
  });
}
