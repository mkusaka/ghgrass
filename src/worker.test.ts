import { expect, test, vi } from "vitest";

vi.mock("cloudflare:workers", () => ({ WorkerEntrypoint: class {} }));
const fetchApp = vi.hoisted(() => vi.fn());
vi.mock("./index", () => ({ default: { fetch: fetchApp } }));

import worker from "./worker";

test.each([
  ["a normal request", "/api/octocat.svg", "max-age=0", 200, "cached"],
  ["a hard reload", "/api/octocat.svg", "no-cache", 200, "fresh"],
  ["a rate limited hard reload", "/api/octocat.svg", "no-cache", 429, "cached"],
  ["a hard reload while GitHub fails", "/api/octocat.svg", "no-cache", 502, "cached"],
  ["a hard reload of the page", "/api/octocat", "no-cache", 200, "cached"],
])("%s", async (_name, path, cacheControl, status, expected) => {
  fetchApp.mockResolvedValue(new Response("fresh", { status }));
  const cached = { fetch: vi.fn(async (_request: Request) => new Response("cached")), purge: vi.fn() };
  const request = new Request(`http://localhost${path}`, { headers: { "Cache-Control": cacheControl } });
  const response = await worker.fetch(request, {} as never, { exports: { Cached: cached, Calendars: {} } } as never);
  expect(await response.text()).toBe(expected);
  // The cached app must not see the header, whatever led there.
  if (expected === "cached") expect(cached.fetch.mock.calls[0]![0].headers.get("Cache-Control")).toBeNull();
});
