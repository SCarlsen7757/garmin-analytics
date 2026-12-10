import createClient from "openapi-fetch";
import type { paths, components } from "./api.generated";
export const api = createClient<paths>({ baseUrl: "" });
export type Schema<T extends keyof components["schemas"]> = components["schemas"][T];
export type Bucket = Schema<"Bucket">;
export type DisplayKind = Schema<"DisplayKind">;
export type Comparison = NonNullable<NonNullable<paths["/api/series"]["get"]["parameters"]["query"]>["comparison"]>;

const fallbackMessage = "Unable to load data. Check the connection and try again.";

// A 400 problem detail describes the request, so it is safe to show; other failures stay generic.
function problemDetail(response: Response, error: unknown): string | undefined {
  if (response.status !== 400 || typeof error !== "object" || error === null) return undefined;
  const detail = (error as { detail?: unknown }).detail;
  return typeof detail === "string" && detail ? detail : undefined;
}

export async function unwrap<T>(
  promise: Promise<{ data?: T; error?: unknown; response: Response }>,
): Promise<T> {
  const result = await promise;
  if (result.response.ok && result.data !== undefined) return result.data;
  throw new Error(problemDetail(result.response, result.error) ?? fallbackMessage);
}
