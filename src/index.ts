import type { Context } from "hono";
import { createFactory } from "hono/factory";
import { HTTPException } from "hono/http-exception";
import * as v from "valibot";

import { fetchActivity } from "./activity";
import type { CalendarEnv } from "./calendar";
import { readCalendar } from "./calendar";
import type { FetchCalendarOptions } from "./github";
import { GitHubError, installationToken } from "./github";
import { activityPath, apiPath, profilePath } from "./paths";
import { renderHtml, renderPng } from "./render";
import { renderSite } from "./site";
import { progressiveSvg } from "./streaming";

type Purge = { purge(tag: string): Promise<boolean> };
export type Bindings = CalendarEnv & {
  // serveCalendar behind Workers Cache.
  CALENDARS: Purge & { fetch(request: Request): Promise<Response> };
  // Set by worker.ts on a hard reload: the cache of this app, to purge once the calendar is new.
  HARD_RELOAD?: Purge;
};
type Env = { Bindings: Bindings };

const CACHE_HEADERS = {
  "Cache-Control": "public, max-age=0",
  "Cloudflare-CDN-Cache-Control": "public, max-age=600, stale-while-revalidate=3600",
};

// GitHub logins: alphanumerics and single hyphens, no leading/trailing hyphen, max 39.
const login = /^[a-z\d](?:[a-z\d]|-(?=[a-z\d])){0,38}$/i;

const params = v.object({
  file: v.pipe(
    v.string(),
    // GitHub logins: alphanumerics and single hyphens, no leading/trailing hyphen, max 39.
    // Legacy links without an image extension redirect to /u/@username.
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

const profileParams = v.object({
  handle: v.pipe(v.string(), v.startsWith("@"), v.transform((handle) => handle.slice(1)), v.regex(login), v.toLowerCase()),
});
const activityParams = v.object({
  username: v.pipe(v.string(), v.regex(login), v.toLowerCase()),
});
const activityQuery = v.object({
  month: v.pipe(
    v.string(),
    v.regex(/^(19[7-9]|20\d)\d-(0[1-9]|1[0-2])$/),
    v.check((month) => month <= new Date().toISOString().slice(0, 7)),
  ),
});

function failGitHub(c: Context<Env>, error: unknown) {
  if (!(error instanceof GitHubError)) throw error;
  if (error.status === 404) return fail(c, 404, "User not found");
  if (error.status === 429) return fail(c, 429, "Too many requests");
  return fail(c, error.status, "GitHub is unavailable");
}

const factory = createFactory<Env>();

const app = factory
  .createApp()
  .get("/", (c) => {
    const username = c.req.query("username");
    const theme = c.req.query("theme") === "dark" ? "dark" : "light";
    if (username === undefined) {
      const launch = c.req.query("launch") === "pwa";
      return c.html(renderSite({ page: "/", theme, launch }), 200, { "Cache-Control": launch ? "no-store" : "no-cache" });
    }
    c.header("Cache-Control", "no-store");
    const trimmed = username.trim().replace(/^@/, "");
    if (!login.test(trimmed)) return c.html(renderSite({ page: "/", theme, invalid: username.trim().slice(0, 40) }), 400);
    return c.redirect(profilePath(trimmed.toLowerCase(), theme), 303);
  })
  .get("/history", (c) => {
    const theme = c.req.query("theme") === "dark" ? "dark" : "light";
    return c.html(renderSite({ page: "/history", theme }), 200, { "Cache-Control": "no-cache" });
  })
  .get(
    "/u/:handle",
    factory.defineHandler({ param: profileParams, query })(async (c, { param: { handle }, query: { theme, year } }) => {
      const url = new URL(c.req.url), canonical = profilePath(handle, theme, year);
      if (url.pathname + url.search !== canonical) return c.redirect(canonical, 301);
      return c.html(renderHtml(handle, theme, url.origin, year), 200, CACHE_HEADERS);
    }),
  )
  .get(
    "/api/:file",
    factory.defineHandler({ param: params, query })(async (c, { param: { file }, query: { theme, year } }) => {
      const { username, image } = file;
      if (!image) return c.redirect(profilePath(username, theme, year), 301);

      // The edge cache is keyed by URL, so letter case and extra parameters are
      // redirected to one canonical URL instead of being cached separately.
      const url = new URL(c.req.url);
      const canonical = apiPath(username, image, theme, year);
      if (url.pathname + url.search !== canonical) {
        return c.redirect(canonical, 301);
      }
      const key = `${username}/${year ?? "last-year"}`;
      const { CALENDARS, HARD_RELOAD } = c.env;
      try {
        if (HARD_RELOAD) {
          // Checked before the purge, so that a refused reload leaves the caches alone.
          const allowed = (await c.env.RATE_LIMITER.limit({ key: username })).success && (await CALENDARS.purge(key));
          if (!allowed) return fail(c, 429, "Too many requests");
        }
        const response = await CALENDARS.fetch(new Request(`https://calendars/${key}`));
        if (!response.ok) throw new GitHubError(response.status as GitHubError["status"]);
        const start = Number(response.headers.get("X-Start"));
        const load = (options?: FetchCalendarOptions) => {
          const calendar = readCalendar(response.body!, options);
          // Read to the end even if the viewer gives up early (Camo does), or a slow graph
          // would never be cached.
          c.executionCtx.waitUntil(
            calendar.then(
              () => HARD_RELOAD?.purge(key),
              // In case the part that did arrive was cached.
              () => CALENDARS.purge(key),
            ),
          );
          return calendar;
        };
        // A PNG can't be drawn incrementally, so it is only sent once complete.
        const body =
          image === "png"
            ? await renderPng((await load()).days, theme, start, year)
            : await progressiveSvg(load, start, theme, year);
        return c.body(body, 200, {
          "Content-Type": image === "png" ? "image/png" : "image/svg+xml; charset=utf-8",
          "Cache-Tag": key,
          "X-Generated": response.headers.get("X-Generated") ?? "",
          // A stream may still fail, so it goes out uncached; later requests use the calendar.
          ...(body instanceof ReadableStream ? { "Cache-Control": "no-store" } : CACHE_HEADERS),
        });
      } catch (error) {
        return failGitHub(c, error);
      }
    }),
  )
  .get(
    "/api/:username/activity.json",
    factory.defineHandler({ param: activityParams, query: activityQuery })(async (c, input) => {
      const { param: { username }, query: { month } } = input;
      const url = new URL(c.req.url);
      const canonical = activityPath(username, month);
      if (url.pathname + url.search !== canonical) return c.redirect(canonical, 301);
      // Limited apart from the graph, so that paging through months never blocks it.
      if (!(await c.env.RATE_LIMITER.limit({ key: `${username}/activity` })).success) {
        return fail(c, 429, "Too many requests");
      }
      try {
        const token = await installationToken({
          clientId: c.env.GITHUB_APP_CLIENT_ID,
          privateKey: c.env.GITHUB_APP_PRIVATE_KEY,
        });
        return c.json(await fetchActivity(token, username, month), 200, CACHE_HEADERS);
      } catch (error) {
        return failGitHub(c, error);
      }
    }),
  )
  .notFound((c) => fail(c, 404, "Not found"))
  .onError((error, c) => {
    // Keep validation failures plain text and uncached instead of sending schema details.
    if (error instanceof HTTPException && error.status === 400) return fail(c, 400, "Bad request");
    console.error(error);
    return fail(c, 500, "Internal error");
  });

export default app;
