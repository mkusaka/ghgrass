import { vValidator } from "@hono/valibot-validator";
import { Hono } from "hono";
import type { Context } from "hono";
import * as v from "valibot";

import type { Calendar, FetchCalendarOptions } from "./github";
import { fetchCalendar, GitHubError, installationToken, yearRange } from "./github";
import { apiPath, renderHtml, renderPng, renderSvg } from "./render";
import { progressiveSvg } from "./streaming";

export type Bindings = {
  GITHUB_APP_CLIENT_ID: string;
  // PKCS#8 PEM.
  GITHUB_APP_PRIVATE_KEY: string;
  // Workers Rate Limiting binding.
  RATE_LIMITER: { limit(options: { key: string }): Promise<{ success: boolean }> };
  // Set by worker.ts on a hard reload: ignore the stored copy, then drop the edge entries with this tag.
  PURGE?: (tag: string) => Promise<unknown>;
};
type Env = { Bindings: Bindings };

const CACHE_HEADERS = {
  "Cache-Control": "public, max-age=0",
  "Cloudflare-CDN-Cache-Control": "public, max-age=600, stale-while-revalidate=3600",
};

// Matches the 600s freshness in CACHE_HEADERS.
const COPY_MAX_AGE_MS = 600_000;
type Copy = Calendar & { start: number; generated: number };
// Keys whose copy is being refetched in this isolate.
const refreshing = new Set<string>();

const params = v.object({
  file: v.pipe(
    v.string(),
    // GitHub logins: alphanumerics and single hyphens, no leading/trailing hyphen, max 39.
    // No extension serves the HTML page; ".html" is redirected there.
    v.regex(/^[a-z\d](?:[a-z\d]|-(?=[a-z\d])){0,38}(?:\.svg|\.png|\.html)?$/i),
    v.transform((file) => {
      const [name, ext] = file.toLowerCase().split(".");
      return { username: name!, image: ext === "svg" || ext === "png" ? ext : undefined };
    }),
  ),
});
const query = v.object({
  theme: v.optional(v.picklist(["light", "dark"]), "light"),
  // Commits can be backdated to before GitHub existed.
  year: v.optional(
    v.pipe(
      v.string(),
      v.regex(/^(19[7-9]|20\d)\d$/),
      v.transform(Number),
      v.check((year) => year <= new Date().getUTCFullYear()),
    ),
  ),
});

function fail(c: Context<Env>, status: 400 | 404 | 429 | 500 | 502 | 503, message: string) {
  return c.text(message, status, { "Cache-Control": "no-store" });
}

const invalid = (result: { success: boolean }, c: Context<Env>) =>
  result.success ? undefined : fail(c, 400, "Bad request");

const app = new Hono<Env>()
  .get(
    "/api/:file",
    vValidator("param", params, invalid),
    vValidator("query", query, invalid),
    async (c) => {
      const { username, image } = c.req.valid("param").file;
      const { theme, year } = c.req.valid("query");

      // The edge cache is keyed by URL, so letter case and extra parameters are
      // redirected to one canonical URL instead of being cached separately.
      const url = new URL(c.req.url);
      const canonical = apiPath(username, image, theme, year);
      if (url.pathname + url.search !== canonical) {
        return c.redirect(canonical, 301);
      }
      if (!image) {
        return c.html(renderHtml(username, theme, url.origin, year), 200, CACHE_HEADERS);
      }

      // The calendar is kept under a private key shared by both themes and image types, so
      // only the first of them calls GitHub. A graph that had to be split is slow to fetch: its
      // copy lives longer and is served while a new one is fetched in the background.
      const key = `${username}/${year ?? "last-year"}`;
      const cache = (caches as unknown as { default: Cache }).default;
      const copyKey = new Request(`${url.origin}/copy/${key}`);
      const { start, end } = yearRange(new Date(), year);
      const load = async ({ onFallback, onChunk }: FetchCalendarOptions = {}) => {
        let split = false;
        const token = await installationToken({
          clientId: c.env.GITHUB_APP_CLIENT_ID,
          privateKey: c.env.GITHUB_APP_PRIVATE_KEY,
        });
        // Without the viewer's abort signal: one that gives up early (Camo does) must not
        // stop the fetch, or a slow graph would never be stored.
        const calendar = await fetchCalendar(token, username, start, end, {
          onFallback: () => {
            split = true;
            return onFallback?.();
          },
          onChunk,
        });
        const copy: Copy = { ...calendar, start, generated: Date.now() };
        const maxAge = split ? 86_400 : COPY_MAX_AGE_MS / 1000;
        await cache
          .put(copyKey, Response.json(copy, { headers: { "Cache-Control": `public, max-age=${maxAge}` } }))
          .catch(console.error);
        await c.env.PURGE?.(key).catch(console.error);
        return calendar;
      };

      const headers = {
        "Content-Type": image === "png" ? "image/png" : "image/svg+xml; charset=utf-8",
        "Cache-Tag": key,
      };
      try {
        const stored = c.env.PURGE ? undefined : await cache.match(copyKey);
        if (stored) {
          const copy = (await stored.json()) as Copy;
          if (Date.now() - copy.generated > COPY_MAX_AGE_MS && !refreshing.has(key)) {
            refreshing.add(key);
            c.executionCtx.waitUntil(
              load()
                .catch(() => {})
                .finally(() => refreshing.delete(key)),
            );
          }
          const body =
            image === "png"
              ? await renderPng(copy.days, theme, copy.start, year)
              : renderSvg(copy.days, theme, copy.start, year, copy.years);
          return c.body(body, 200, { ...headers, ...CACHE_HEADERS });
        }

        if (!(await c.env.RATE_LIMITER.limit({ key: username })).success) {
          return fail(c, 429, "Too many requests");
        }
        const loadToEnd = (options?: FetchCalendarOptions) => {
          const calendar = load(options);
          c.executionCtx.waitUntil(calendar.catch(() => {}));
          return calendar;
        };
        // A PNG can't be drawn incrementally, so it is only sent once complete.
        const body =
          image === "png"
            ? await renderPng((await loadToEnd()).days, theme, start, year)
            : await progressiveSvg(loadToEnd, start, theme, year);
        // A stream may still fail, so it goes out uncached; later requests use the copy.
        return c.body(body, 200, {
          ...headers,
          ...(body instanceof ReadableStream ? { "Cache-Control": "no-store" } : CACHE_HEADERS),
        });
      } catch (error) {
        if (!(error instanceof GitHubError)) throw error;
        if (error.status === 404) return fail(c, 404, "User not found");
        return fail(c, error.status, "GitHub is unavailable");
      }
    },
  )
  .notFound((c) => fail(c, 404, "Not found"))
  .onError((error, c) => {
    console.error(error);
    return fail(c, 500, "Internal error");
  });

export default app;
