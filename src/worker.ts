import { WorkerEntrypoint } from "cloudflare:workers";

import type { Bindings } from "./index";
import app from "./index";

/** The app behind Workers Cache. */
export class Cached extends WorkerEntrypoint<Bindings> {
  override fetch(request: Request) {
    return app.fetch(request, this.env, this.ctx);
  }

  // A purge only reaches the cache of the entrypoint that makes it. RPC calls are never cached.
  async purge(tag: string) {
    const { success, errors } = await this.ctx.cache.purge({ tags: [tag] });
    if (!success) console.error("purge failed", errors);
  }
}

/**
 * Runs uncached in front of `Cached`, because Workers Cache ignores the `no-cache` that
 * browsers send on a hard reload: such a request fetches the graph from GitHub again.
 */
export default {
  async fetch(request: Request, env: Bindings, ctx: WorkerEntrypoint["ctx"]) {
    const cached = ctx.exports.Cached;
    const headers = new Headers(request.headers);
    const hardReload = headers.get("Cache-Control")?.includes("no-cache");
    if (hardReload && /\.(svg|png)$/i.test(new URL(request.url).pathname)) {
      const response = await app.fetch(request, { ...env, PURGE: (tag) => cached.purge(tag) }, ctx);
      // When rate limited or GitHub fails, what is cached is better than an error.
      if (response.status !== 429 && response.status < 500) return response;
    }
    headers.delete("Cache-Control");
    headers.delete("Pragma");
    return cached.fetch(new Request(request, { headers }));
  },
};
