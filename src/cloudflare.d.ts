// The parts of the Workers runtime that worker.ts uses.
declare module "cloudflare:workers" {
  type Context = {
    waitUntil(promise: Promise<unknown>): void;
    passThroughOnException(): void;
    props: unknown;
    cache: { purge(options: { tags: string[] }): Promise<{ success: boolean; errors: unknown[] }> };
    exports: { Cached: { fetch(request: Request): Promise<Response>; purge(tag: string): Promise<void> } };
  };
  export class WorkerEntrypoint<Env = unknown> {
    protected env: Env;
    ctx: Context;
    fetch?(request: Request): Response | Promise<Response>;
  }
}
