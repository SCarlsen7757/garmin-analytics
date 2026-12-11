import type { NextRequest } from "next/server";
import { isRunId } from "@/lib/views";

const maxBodyBytes = 1024;
const timeoutMs = 30_000;

async function proxy(request: NextRequest, context: { params: Promise<{ path: string[] }> }) {
  const { path } = await context.params;
  const allowed = [
    "overview",
    "metrics",
    "series",
    "activities",
    "sync",
    "health",
    "system",
    "config",
    "insights",
    "routes",
  ];
  if (
    !allowed.includes(path[0]) ||
    path.length > 2 ||
    (path.length === 2 &&
      !(path[0] === "activities" && isRunId(path[1])) &&
      !(
        path[0] === "insights" &&
        ["running", "streak", "sleep", "health", "explorer"].includes(path[1])
      )) ||
    (path[0] === "insights" && path.length !== 2)
  )
    return new Response(null, { status: 404 });
  if (request.method === "POST" && (path[0] !== "sync" || path.length !== 1))
    return new Response(null, { status: 405 });
  if (request.method === "POST") {
    const site = request.headers.get("sec-fetch-site");
    if (site !== null && site !== "same-origin" && site !== "none")
      return new Response(null, { status: 403 });
    const origin = request.headers.get("origin");
    if (origin !== null) {
      let originHost: string;
      try {
        if (origin === "null") throw new Error("opaque origin");
        originHost = new URL(origin).host;
      } catch {
        return new Response(null, { status: 403 });
      }
      if (originHost !== request.headers.get("host")) return new Response(null, { status: 403 });
    }
    if (!request.headers.get("content-type")?.startsWith("application/json"))
      return new Response(null, { status: 415 });
    const declaredLength = Number(request.headers.get("content-length"));
    if (request.headers.has("content-length") && declaredLength > maxBodyBytes)
      return new Response(null, { status: 413 });
  }
  const target = `${process.env.BACKEND_URL ?? "http://localhost:5080"}/${path[0] === "health" ? "health" : `api/${path.join("/")}`}${request.nextUrl.search}`;
  try {
    let body: string | undefined;
    if (request.method === "POST") {
      body = "";
      const reader = request.body?.getReader();
      if (reader) {
        const bytes = new Uint8Array(maxBodyBytes);
        let length = 0;
        try {
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            if (length + value.byteLength > maxBodyBytes) {
              void reader.cancel().catch(() => {});
              return new Response(null, { status: 413 });
            }
            bytes.set(value, length);
            length += value.byteLength;
          }
        } finally {
          reader.releaseLock();
        }
        body = new TextDecoder().decode(bytes.subarray(0, length));
      }
    }
    const response = await fetch(target, {
      method: request.method,
      body,
      headers: { "Content-Type": "application/json" },
      cache: "no-store",
      // A query the browser cancels, such as one for a range the user has already left, stops the backend's work too.
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(timeoutMs)]),
    });
    return new Response(response.body, {
      status: response.status,
      headers: {
        "Content-Type": response.headers.get("content-type") ?? "application/json",
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    // The browser went away: nobody reads this response, so do not report the backend as down.
    if (request.signal.aborted) return new Response(null, { status: 499 });
    if (error instanceof DOMException && error.name === "TimeoutError")
      return Response.json(
        { detail: "The analytics service took too long to answer. Please try again." },
        { status: 504 },
      );
    return Response.json(
      { detail: "The analytics service is unavailable. Please try again shortly." },
      { status: 503 },
    );
  }
}
export const GET = proxy;
export const POST = proxy;
