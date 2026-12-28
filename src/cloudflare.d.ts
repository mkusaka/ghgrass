// The parts of the Workers runtime that worker.ts uses.
declare module "cloudflare:workers" {
  type Entrypoint = { fetch(request: Request): Promise<Response>; purge(tag: string): Promise<boolean> };
  type Context = {
    waitUntil(promise: Promise<unknown>): void;
    passThroughOnException(): void;
    props: unknown;
    cache: { purge(options: { tags: string[] }): Promise<{ success: boolean; errors: unknown[] }> };
    exports: { Cached: Entrypoint; Calendars: Entrypoint };
  };
  export class WorkerEntrypoint<Env = unknown> {
    protected env: Env;
    ctx: Context;
    fetch?(request: Request): Response | Promise<Response>;
  }
}
