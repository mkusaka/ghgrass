import { afterEach, expect, test, vi } from "vitest";

import type { CalendarEnv } from "./calendar";
import { serveCalendar } from "./calendar";
import app from "./index";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const pending: Promise<unknown>[] = [];
const ctx = { waitUntil: (p: Promise<unknown>) => void pending.push(p), passThroughOnException() {} };
const allow = { limit: async () => ({ success: true }) };
const { privateKey } = await crypto.subtle.generateKey(
  { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
  true,
  ["sign", "verify"],
);
const pkcs8 = btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.exportKey("pkcs8", privateKey))));
const calendarEnv = {
  GITHUB_APP_CLIENT_ID: "Iv23liTest",
  // A single-line key with "\n" escapes, as in .dev.vars (PEM armor omitted).
  GITHUB_APP_PRIVATE_KEY: pkcs8.replace(/.{64}/g, "$&\\n"),
  RATE_LIMITER: allow,
};
// Workers Cache is stood in for by `stored`, if given.
function bindings(env: CalendarEnv = calendarEnv, stored?: Map<string, Response>) {
  const purge = vi.fn(async (key: string) => {
    stored?.delete(`/${key}`);
    return true;
  });
  const fetch = async (request: Request) => {
    const { pathname } = new URL(request.url);
    const hit = stored?.get(pathname);
    if (hit) return hit.clone();
    const response = await serveCalendar(request, env);
    if (response.ok) stored?.set(pathname, response.clone());
    return response;
  };
  return { ...env, CALENDARS: { fetch, purge } };
}
const env = bindings();

// Answers the App token endpoints with "secret-token" and GraphQL with `graphql()`.
function stubGitHub(graphql: () => Response | Promise<Response> = () => Response.json({ data: { user: { contributionsCollection: {
  contributionCalendar: { weeks: [{ contributionDays: [
    { date: "2026-11-15", contributionCount: 3, contributionLevel: "FOURTH_QUARTILE" },
  ] }] },
} } } })) {
  const fetchMock = vi.fn(async (url: string, _init: RequestInit) => {
    if (url.endsWith("/app/installations")) return Response.json([{ id: 1 }]);
    if (url.endsWith("/access_tokens")) {
      return Response.json({ token: "secret-token", expires_at: "2999-01-01T00:00:00Z" });
    }
    return graphql();
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}
const graphqlCalls = (fetchMock: ReturnType<typeof stubGitHub>) =>
  fetchMock.mock.calls.filter(([url]) => url.endsWith("/graphql"));

test("returns the graph as cacheable SVG", async () => {
  vi.useFakeTimers({ now: new Date("2026-11-15T12:00:00Z"), toFake: ["Date"] });
  const fetchMock = stubGitHub();
  const response = await app.request("/api/octocat.svg", {}, env, ctx as never);
  expect(response.status).toBe(200);
  expect(response.headers.get("Content-Type")).toBe("image/svg+xml; charset=utf-8");
  expect(response.headers.get("Cache-Control")).toBe("public, max-age=0");
  expect(response.headers.get("Cloudflare-CDN-Cache-Control")).toBe(
    "public, max-age=600, stale-while-revalidate=3600",
  );
  expect(await response.text()).toContain("3 contributions on Nov 15, 2026");

  const [, init] = graphqlCalls(fetchMock)[0]!;
  expect(new Headers(init.headers).get("Authorization")).toBe("Bearer secret-token");
  expect(JSON.parse(init.body as string).variables).toEqual({
    login: "octocat",
    from: "2025-11-16T00:00:00Z",
    to: "2026-11-15T23:59:59Z",
  });
});

test("serves a cacheable HTML page that embeds the SVG URL without calling GitHub", async () => {
  const fetchMock = stubGitHub();
  const response = await app.request("/u/@octocat?theme=dark", {}, env, ctx as never);
  expect(response.status).toBe(200);
  expect(response.headers.get("Content-Type")).toBe("text/html; charset=UTF-8");
  expect(response.headers.get("Cloudflare-CDN-Cache-Control")).toBe(
    "public, max-age=600, stale-while-revalidate=3600",
  );
  const html = await response.text();
  expect(html).toContain('<meta name="viewport" content="width=device-width, initial-scale=1"/>');
  expect(html).toContain("<title>octocat&#39;s contributions</title>");
  expect(html).toContain('<link rel="icon" href="data:image/svg+xml,');
  expect(html).toContain('<meta property="og:url" content="http://localhost/u/@octocat?theme=dark"/>');
  expect(html).toContain('<meta property="og:image" content="http://localhost/api/octocat.png?theme=dark"/>');
  expect(html).toContain('<html lang="en" data-theme="dark">');
  expect(html).toContain('id="detail-app" data-username="octocat" data-theme="dark" data-width="717" data-height="122"');
  expect(html).toContain('<noscript>');
  expect(html).toContain('data="/api/octocat.svg?theme=dark" width="717" height="122"');
  expect(html).toContain('<a class="brand-icon" href="/?theme=dark" aria-label="ghgrass home"><img class="brand-mark"');
  expect(html).toContain('<h1><a href="https://github.com/octocat">octocat</a></h1>');
  expect(fetchMock).not.toHaveBeenCalled();
});

test("loads the detail UI and stylesheet without inline scripts or event handlers", async () => {
  const html = await (await app.request("/u/@octocat?theme=dark", {}, env, ctx as never)).text();
  expect(html).toContain('<script type="module" src="/app.js"></script>');
  expect(html).toContain('<link rel="stylesheet" href="/site.css"/>');
  expect(html).toContain('<link rel="stylesheet" href="/detail.css"/>');
  expect(html).toContain('<link rel="manifest" href="/manifest.webmanifest"/>');
  expect(html).toContain('href="/?theme=dark">Open a graph</a>');
  expect(html).not.toMatch(/<script>|<style|\son\w+=/i);
});

test("returns the graph as PNG", async () => {
  stubGitHub();
  const response = await app.request("/api/octocat.png", {}, env, ctx as never);
  expect(response.status).toBe(200);
  expect(response.headers.get("Content-Type")).toBe("image/png");
  const png = new Uint8Array(await response.arrayBuffer());
  expect([...png.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const view = new DataView(png.buffer);
  const chunks: Record<string, Uint8Array<ArrayBuffer>> = {};
  for (let at = 8; at < png.length; at += 12 + view.getUint32(at)) {
    const type = new TextDecoder().decode(png.subarray(at + 4, at + 8));
    chunks[type] = png.subarray(at + 8, at + 8 + view.getUint32(at));
  }
  const width = view.getUint32(16), height = view.getUint32(20);
  const raw = await new Response(
    new Blob([chunks.IDAT!]).stream().pipeThrough(new DecompressionStream("deflate")),
  ).bytes();
  expect(raw.length).toBe((width + 1) * height);
  // The heading's solid color (light theme #1f2328) is in the palette and drawn.
  const palette = chunks.PLTE!;
  const solid = [...Array(palette.length / 3).keys()].find(
    (i) => palette[i * 3] === 0x1f && palette[i * 3 + 1] === 0x23 && palette[i * 3 + 2] === 0x28,
  );
  expect(raw).toContain(solid);
});

test("renders the dark theme", async () => {
  stubGitHub();
  const response = await app.request("/api/octocat.svg?theme=dark", {}, env, ctx as never);
  expect(await response.text()).toContain("#56d364");
});

test.each([
  ["/api/Octocat.svg", "/api/octocat.svg"],
  ["/api/octocat.svg?theme=light", "/api/octocat.svg"],
  ["/api/octocat.svg?theme=dark&utm=x", "/api/octocat.svg?theme=dark"],
  ["/api/Octocat?theme=light", "/u/@octocat"],
  ["/api/octocat.html?theme=dark", "/u/@octocat?theme=dark"],
  ["/api/octocat?year=2025&theme=dark", "/u/@octocat?theme=dark&year=2025"],
  ["/u/@OctoCat?year=2025&theme=dark&x=1", "/u/@octocat?theme=dark&year=2025"],
  ["/api/octocat.svg?year=2025&theme=dark", "/api/octocat.svg?theme=dark&year=2025"],
])("redirects %s to the canonical URL", async (path, location) => {
  const fetchMock = stubGitHub();
  const response = await app.request(path, {}, env, ctx as never);
  expect(response.status).toBe(301);
  expect(response.headers.get("Location")).toBe(location);
  expect(fetchMock).not.toHaveBeenCalled();
});

test.each([
  "/api/-octocat.svg",
  "/api/octo--cat.svg",
  "/api/octocat-.svg",
  `/api/${"a".repeat(40)}.svg`,
  "/api/octocat.jpg",
  "/api/octocat.svg.html",
  "/api/octo.cat",
  "/api/octocat.svg?theme=blue",
  "/api/octocat.svg?year=1969",
  "/api/octocat.svg?year=2099",
  "/u/octocat",
  "/u/@octo--cat",
  "/u/@octocat?theme=blue",
  "/api/-octocat/activity.json?month=2026-11",
  "/api/octocat/activity.json",
  "/api/octocat/activity.json?month=2026-12",
  "/api/octocat/activity.json?month=2026-13",
])("rejects %s with an uncached 400 before doing any work", async (path) => {
  vi.useFakeTimers({ now: new Date("2026-11-15T12:00:00Z"), toFake: ["Date"] });
  const fetchMock = stubGitHub();
  const limit = vi.fn(allow.limit);
  const response = await app.request(path, {}, { ...env, RATE_LIMITER: { limit } }, ctx as never);
  expect(response.status).toBe(400);
  expect(response.headers.get("Content-Type")).toMatch(/^text\/plain\b/i);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  expect(response.headers.get("Cloudflare-CDN-Cache-Control")).toBeNull();
  expect(await response.text()).toBe("Bad request");
  expect(limit).not.toHaveBeenCalled();
  expect(fetchMock).not.toHaveBeenCalled();
});

test("returns 404 for missing users", async () => {
  stubGitHub(() => Response.json({ data: { user: null }, errors: [{ type: "NOT_FOUND" }] }));
  const response = await app.request("/api/nobody.svg", {}, env, ctx as never);
  expect(response.status).toBe(404);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
});

test("returns 429 when the rate limiter refuses", async () => {
  const fetchMock = stubGitHub();
  const response = await app.request("/api/octocat.svg", {}, bindings({ ...calendarEnv, RATE_LIMITER: { limit: async () => ({ success: false }) } }), ctx as never);
  expect(response.status).toBe(429);
  expect(fetchMock).not.toHaveBeenCalled();
});

test("hides GitHub failures and the token behind an uncached 503", async () => {
  stubGitHub(() => new Response("bad credentials secret-token", { status: 401 }));
  const response = await app.request("/api/octocat.svg", {}, env, ctx as never);
  expect(response.status).toBe(503);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  expect(response.headers.get("Cloudflare-CDN-Cache-Control")).toBeNull();
  expect(await response.text()).not.toContain("secret-token");
});

test("hides unexpected errors behind an uncached 500", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const response = await app.request("/api/octocat.svg", {}, bindings({ ...calendarEnv, RATE_LIMITER: { limit: async () => { throw new Error("secret-token"); } } }), ctx as never);
  expect(response.status).toBe(500);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  expect(await response.text()).not.toContain("secret-token");
});

test.each(["/", "/?theme=dark", "/?launch=pwa"])("serves search and viewed users together at %s", async (path) => {
  const response = await app.request(path, {}, env, ctx as never);
  expect(response.status).toBe(200);
  const html = await response.text();
  expect(html).toContain('<h1>Open a graph</h1>');
  expect(html).toContain('<form class="open-form" action="/">');
  expect(html).toContain('id="viewed-users"');
  expect(html).toContain('id="history-app"');
  expect(html).toContain(`data-theme="${path.includes("theme=dark") ? "dark" : "light"}"`);
  expect(html).toContain('<link rel="manifest" href="/manifest.webmanifest"/>');
  expect(html.includes("data-launch")).toBe(path === "/?launch=pwa");
});

test.each([["/history", "/#viewed-users"], ["/history?theme=dark", "/?theme=dark#viewed-users"]])(
  "redirects the old history URL %s to the home page section",
  async (path, location) => {
    const response = await app.request(path, {}, env, ctx as never);
    expect(response.status).toBe(301);
    expect(response.headers.get("Location")).toBe(location);
  },
);

test("opens the canonical graph page in the current theme from the username form", async () => {
  const response = await app.request("/?username=%20%40OctoCat%20&theme=dark", {}, env, ctx as never);
  expect(response.status).toBe(303);
  expect(response.headers.get("Location")).toBe("/u/@octocat?theme=dark");
  expect(response.headers.get("Cache-Control")).toBe("no-store");
});

test("does not start the pinned launch when username validation fails", async () => {
  const response = await app.request("/?username=octo--cat", {}, env, ctx as never);
  expect(response.status).toBe(400);
  const html = await response.text();
  expect(html).toContain("Enter a valid GitHub username.");
  expect(html).not.toContain("data-launch");
});

test("returns an uncached 404 for other paths", async () => {
  const response = await app.request("/missing", {}, env, ctx as never);
  expect(response.status).toBe(404);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
});

const day = (contributionCount = 3) =>
  Response.json({ data: { user: { contributionsCollection: { contributionCalendar: { weeks: [{ contributionDays: [
    { date: "2026-11-15", contributionCount, contributionLevel: "FOURTH_QUARTILE" },
  ] }] } } } } });

test("streams the SVG uncached while a split range is fetched, then serves it whole", async () => {
  vi.useFakeTimers({ now: new Date("2026-11-15T12:00:00Z"), toFake: ["Date"] });
  let calls = 0;
  const fetchMock = stubGitHub(async () => {
    const call = ++calls;
    await new Promise((resolve) => setTimeout(resolve, call));
    vi.setSystemTime(Date.now() + 2_000);
    // The whole year fails all 3 attempts.
    return call <= 3 ? new Response("", { status: 502 }) : day();
  });
  const stored = new Map<string, Response>();
  const env = bindings(calendarEnv, stored);
  const response = await app.request("/api/octocat.svg", {}, env, ctx as never);
  expect(response.status).toBe(200);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  const text = await response.text();
  expect(text).toContain('id="d-2026-11-15"');
  expect(text.endsWith("</svg>")).toBe(true);
  expect(stored.get("/octocat/last-year")!.headers.get("Cache-Control")).toBe(
    "public, max-age=600, stale-while-revalidate=86400",
  );

  const requests = graphqlCalls(fetchMock).length;
  const dark = await app.request("/api/octocat.svg?theme=dark", {}, env, ctx as never);
  expect(dark.headers.get("Cache-Control")).toBe("public, max-age=0");
  expect(await dark.text()).toContain("#56d364");
  expect(graphqlCalls(fetchMock)).toHaveLength(requests);
});

test("fetches a graph once for both themes and image types, but separately per year", async () => {
  vi.useFakeTimers({ now: new Date("2026-11-15T12:00:00Z"), toFake: ["Date"] });
  const fetchMock = stubGitHub();
  const stored = new Map<string, Response>();
  const env = bindings(calendarEnv, stored);
  const get = (path: string) => app.request(path, {}, env, ctx as never);
  await get("/api/octocat.svg");
  expect(stored.get("/octocat/last-year")!.headers.get("Cache-Control")).toBe("public, max-age=600");
  const dark = await get("/api/octocat.svg?theme=dark");
  expect(dark.headers.get("Cloudflare-CDN-Cache-Control")).toBe("public, max-age=600, stale-while-revalidate=3600");
  expect(await dark.text()).toContain("#56d364");
  expect((await get("/api/octocat.png")).headers.get("Content-Type")).toBe("image/png");
  expect(graphqlCalls(fetchMock)).toHaveLength(1);

  await get("/api/octocat.svg?theme=dark&year=2025");
  await get("/api/octocat.svg?year=2025");
  expect(graphqlCalls(fetchMock)).toHaveLength(2);
  expect(JSON.parse(graphqlCalls(fetchMock)[1]![1].body as string).variables).toMatchObject({
    from: "2025-01-01T00:00:00Z",
    to: "2025-12-31T23:59:59Z",
  });
});

test("a hard reload replaces the calendar, then purges the images", async () => {
  let count = 0;
  const fetchMock = stubGitHub(() => day(++count));
  const env = bindings(calendarEnv, new Map());
  await app.request("/api/octocat.svg", {}, env, ctx as never);
  const purge = vi.fn(async () => {
    expect(graphqlCalls(fetchMock)).toHaveLength(2);
    return true;
  });
  const hard = { ...env, HARD_RELOAD: { purge } };
  const response = await app.request("/api/octocat.svg", {}, hard, ctx as never);
  expect(response.headers.get("Cache-Tag")).toBe("octocat/last-year");
  expect(await response.text()).toContain("2 contributions on");
  await Promise.all(pending);
  expect(purge).toHaveBeenCalledExactlyOnceWith("octocat/last-year");

  // A refused one leaves both caches alone.
  env.CALENDARS.purge.mockClear();
  const refused = { ...hard, RATE_LIMITER: { limit: async () => ({ success: false }) } };
  expect((await app.request("/api/octocat.svg", {}, refused, ctx as never)).status).toBe(429);
  expect(env.CALENDARS.purge).not.toHaveBeenCalled();
  expect(purge).toHaveBeenCalledOnce();
});

test("passes the selected year to the client and keeps it in image and preview URLs", async () => {
  const html = await (await app.request("/u/@octocat?theme=dark&year=2025", {}, env, ctx as never)).text();
  expect(html).toContain('data-year="2025"');
  expect(html).toContain('data="/api/octocat.svg?theme=dark&amp;year=2025"');
  expect(html).toContain('content="http://localhost/api/octocat.png?theme=dark&amp;year=2025"');
});

test("cuts off a stream that fails midway and purges its calendar", async () => {
  vi.useFakeTimers({ now: new Date("2026-11-15T12:00:00Z"), toFake: ["Date"] });
  let calls = 0;
  stubGitHub(() => {
    vi.setSystemTime(Date.now() + 2_000);
    // The whole year fails 3 times, one chunk succeeds, the rest fail down to single days.
    return ++calls === 4 ? day() : new Response("", { status: 502 });
  });
  const env = bindings();
  const response = await app.request("/api/octocat.svg", {}, env, ctx as never);
  await expect(response.text()).rejects.toThrow();
  await Promise.all(pending);
  expect(env.CALENDARS.purge).toHaveBeenCalledExactlyOnceWith("octocat/last-year");
});

test("serves cacheable activity JSON, limited apart from the graph", async () => {
  vi.useFakeTimers({ now: new Date("2026-11-15T12:00:00Z"), toFake: ["Date"] });
  const fetchMock = stubGitHub();
  const limit = vi.fn(allow.limit);
  const get = (path: string) => app.request(path, {}, { ...env, RATE_LIMITER: { limit } }, ctx as never);
  const response = await get("/api/octocat/activity.json?month=2026-11");
  expect(response.status).toBe(200);
  expect(response.headers.get("Content-Type")).toMatch(/^application\/json\b/);
  expect(await response.json()).toMatchObject({ login: "octocat", start: Date.UTC(2026, 10, 1), end: Date.UTC(2026, 10, 15) });
  expect(response.headers.get("Cloudflare-CDN-Cache-Control")).toContain("max-age=600");
  expect(limit).toHaveBeenCalledWith({ key: "octocat/activity" });
  expect(graphqlCalls(fetchMock)).toHaveLength(1);

  expect((await get("/api/Octocat/activity.json?month=2026-11&x=1")).headers.get("Location")).toBe("/api/octocat/activity.json?month=2026-11");
  expect((await get("/api/octocat/activity?month=2026-11")).status).toBe(404);
});
