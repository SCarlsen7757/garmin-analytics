import { useQuery } from "@tanstack/react-query";
import { api, unwrap } from "@/lib/api";

// The metric registry: labels, units and display kinds. It changes only with a new backend version.
export function useMetrics() {
  return useQuery({
    queryKey: ["metrics"],
    queryFn: () => unwrap(api.GET("/api/metrics")),
    staleTime: Infinity,
  });
}
