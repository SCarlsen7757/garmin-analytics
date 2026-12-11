import { useQuery } from "@tanstack/react-query";
import { queries } from "@/lib/queries";

export function useMetrics() {
  return useQuery(queries.metrics());
}
