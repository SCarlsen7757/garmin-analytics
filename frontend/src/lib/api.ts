import createClient from "openapi-fetch";
import type { paths, components } from "./api.generated";
export const api = createClient<paths>({ baseUrl: "" });
export type Schema<T extends keyof components["schemas"]> = components["schemas"][T];
export async function unwrap<T>(
  promise: Promise<{ data?: T; error?: unknown; response: Response }>,
): Promise<T> {
  const result = await promise;
  if (!result.response.ok || result.data === undefined)
    throw new Error("Unable to load data. Check the connection and try again.");
  return result.data;
}
