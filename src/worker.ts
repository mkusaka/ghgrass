import { WorkerEntrypoint } from "cloudflare:workers";

import type { CalendarEnv } from "./calendar";
import { serveCalendar } from "./calendar";
import app from "./index";

class CachedEntrypoint extends WorkerEntrypoint<CalendarEnv> {
  // A purge only reaches the cache of the entrypoint that makes it. RPC calls are never cached.
  async purge(tag: string) {
    const { success, errors } = await this.ctx.cache.purge({ tags: [tag] });
    if (!success) console.error("purge failed", errors);
    return success;
  }
}

/** GitHub's calendars behind Workers Cache, shared by both themes and image types. */
export class Calendars extends CachedEntrypoint {
  override fetch(request: Request) {
    return serveCalendar(request, this.env);
  }
}

/** The app behind Workers Cache. */
export class Cached extends CachedEntrypoint {
  override fetch(request: Request) {
    return app.fetch(request, { ...this.env, CALENDARS: this.ctx.exports.Calendars }, this.ctx);
  }
}

/**
 * Runs uncached in front of `Cached`, because Workers Cache ignores the `no-cache` that
 * browsers send on a hard reload: such a request fetches the graph from GitHub again.
 */
export default {
  async fetch(request: Request, env: CalendarEnv, ctx: WorkerEntrypoint["ctx"]) {
    const { Cached, Calendars } = ctx.exports;
    const headers = new Headers(request.headers);
    const hardReload = headers.get("Cache-Control")?.includes("no-cache");
    if (hardReload && /\.(svg|png)$/i.test(new URL(request.url).pathname)) {
      const response = await app.fetch(request, { ...env, CALENDARS: Calendars, HARD_RELOAD: Cached }, ctx);
      // When rate limited or GitHub fails, what is cached is better than an error.
      if (response.status !== 429 && response.status < 500) return response;
    }
    headers.delete("Cache-Control");
    headers.delete("Pragma");
    return Cached.fetch(new Request(request, { headers }));
  },
};
