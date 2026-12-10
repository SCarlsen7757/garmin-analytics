import { expect, test } from "vitest";
import { unwrap } from "./api";

const response = (status: number) => new Response(null, { status });

test("unwrap returns data from successful responses", async () => {
  await expect(unwrap(Promise.resolve({ data: [1], response: response(200) }))).resolves.toEqual([
    1,
  ]);
});

test("unwrap shows request problems but hides server errors", async () => {
  const problem = { status: 400, detail: "Unknown metric." };
  await expect(
    unwrap(Promise.resolve({ error: problem, response: response(400) })),
  ).rejects.toThrow("Unknown metric.");
  await expect(
    unwrap(Promise.resolve({ error: { detail: "stack trace" }, response: response(500) })),
  ).rejects.toThrow("Unable to load data");
});
