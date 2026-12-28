import type { Calendar, FetchCalendarOptions } from "./github";
import { fetchCalendar, GitHubError, installationToken, yearRange } from "./github";
import type { Day } from "./types";

export type CalendarEnv = {
  GITHUB_APP_CLIENT_ID: string;
  // PKCS#8 PEM.
  GITHUB_APP_PRIVATE_KEY: string;
  // Workers Rate Limiting binding.
  RATE_LIMITER: { limit(options: { key: string }): Promise<{ success: boolean }> };
};

/**
 * Answers `/<username>/<year or "last-year">` with the calendar from GitHub, for Workers Cache
 * to keep: unlike the Cache API, it is shared between data centers, and the Workers rendering
 * a graph's themes and image types often run in different ones.
 *
 * The body is a line of JSON with the Calendar. If the range had to be split, a line with the
 * days of each chunk precedes it as it arrives.
 */
export async function serveCalendar(request: Request, env: CalendarEnv): Promise<Response> {
  const key = new URL(request.url).pathname.slice(1);
  const [username, period] = key.split("/") as [string, string];
  const failure = (status: number) => new Response(null, { status, headers: { "Cache-Control": "no-store" } });
  if (!(await env.RATE_LIMITER.limit({ key: username })).success) return failure(429);

  const { start, end } = yearRange(new Date(), period === "last-year" ? undefined : Number(period));
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  const stream = new ReadableStream<Uint8Array>({ start: (c) => void (controller = c) });
  const encoder = new TextEncoder();
  const send = (line: Day[] | Calendar) => controller.enqueue(encoder.encode(JSON.stringify(line) + "\n"));

  return new Promise((resolve, reject) => {
    const respond = (cacheControl: string) =>
      resolve(
        new Response(stream, {
          headers: {
            "Content-Type": "application/x-ndjson",
            "Cache-Control": cacheControl,
            "Cache-Tag": key,
            "X-Start": String(start),
            "X-Generated": new Date().toISOString(),
          },
        }),
      );
    let split = false;
    installationToken({ clientId: env.GITHUB_APP_CLIENT_ID, privateKey: env.GITHUB_APP_PRIVATE_KEY })
      .then((token) =>
        fetchCalendar(token, username, start, end, {
          onFallback: () => {
            split = true;
            // Slow to fetch, so an old one is served while it is fetched again.
            respond("public, max-age=600, stale-while-revalidate=86400");
          },
          onChunk: send,
        }),
      )
      .then((calendar) => {
        send(calendar);
        controller.close();
        if (!split) respond("public, max-age=600");
      })
      .catch((error) => {
        if (split) controller.error(error);
        else if (error instanceof GitHubError) resolve(failure(error.status));
        else reject(error);
      });
  });
}

// A cached calendar arrives at once; one still being fetched from GitHub takes longer.
const CACHED_WITHIN_MS = 1_000;

/**
 * Reads serveCalendar's body. The callbacks are as in fetchCalendar, but are only used if the
 * calendar is still being fetched, not when a split one comes from the cache.
 */
export async function readCalendar(
  body: ReadableStream<Uint8Array>,
  { onFallback, onChunk }: FetchCalendarOptions = {},
): Promise<Calendar> {
  const began = Date.now();
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let text = "";
  let streaming = false;
  let waiting: Day[][] = [];
  for (;;) {
    // Cut off, with an error or without: the fetch failed after the first chunk.
    const { done, value } = await reader.read().catch(() => ({ done: true, value: undefined }));
    if (done) throw new GitHubError(502);
    const lines = (text + decoder.decode(value, { stream: true })).split("\n");
    text = lines.pop()!;
    for (const line of lines) {
      const data = JSON.parse(line) as Day[] | Calendar;
      if (!Array.isArray(data)) return data;
      waiting.push(data);
    }
    if (!streaming && Date.now() - began < CACHED_WITHIN_MS) continue;
    if (!streaming) await onFallback?.();
    streaming = true;
    for (const days of waiting) await onChunk?.(days);
    waiting = [];
  }
}
