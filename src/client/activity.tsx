import { hc } from "hono/client";
import { Suspense, use, useLayoutEffect, useRef, useState } from "hono/jsx/dom";
import type { RefObject } from "hono/jsx/dom";

import type { Activity } from "../activity";
import type app from "../index";
import { ActivityMonth, previousActivityMonth } from "./activity-month";

const activity = hc<typeof app>(location.origin).api[":username"]["activity.json"];

async function fetchMonth(username: string, month: string): Promise<Activity> {
  const response = await activity.$get({ param: { username }, query: { month } });
  if (!response.ok) throw new Error(`Activity request failed: ${response.status}`);
  return response.json();
}

export function startActivity(username: string, year?: number) {
  const now = new Date().toISOString().slice(0, 7);
  const month = year !== undefined && year < Number(now.slice(0, 4)) ? `${year}-12` : now;
  // Keep expected network errors inside the timeline so the fallback can offer a retry.
  return { month, result: fetchMonth(username, month).catch(() => null) };
}

export type InitialActivity = ReturnType<typeof startActivity>;

function Timeline({ username, initial, root }: {
  username: string;
  initial: InitialActivity;
  root: RefObject<HTMLDivElement | null>;
}) {
  const first = use(initial.result);
  const [months, setMonths] = useState<Activity[]>(() => first ? [first] : []);
  const [status, setStatus] = useState<"loading" | "error" | "idle">(first ? "idle" : "error");
  const button = useRef<HTMLButtonElement>(null);
  const focusNext = useRef(false);
  const pending = useRef(false);
  const last = months.at(-1);
  const next = last ? previousActivityMonth(last) : initial.month;

  async function load(month: string) {
    if (pending.current) return;
    const focused = document.activeElement === button.current;
    pending.current = true;
    setStatus("loading");
    try {
      const activity = await fetchMonth(username, month);
      focusNext.current = focused && (document.activeElement === button.current || document.activeElement === document.body);
      setMonths((existing) => [...existing, activity]);
      setStatus("idle");
    } catch {
      setStatus("error");
    } finally {
      pending.current = false;
    }
  }

  useLayoutEffect(() => {
    if (focusNext.current) {
      focusNext.current = false;
      root.current?.querySelector<HTMLElement>("article:last-of-type")?.focus({ preventScroll: true });
    }
  }, [months]);

  return (
    <>
      {months.map((activity) => <ActivityMonth key={activity.start} activity={activity} />)}
      {next && (
        <button type="button" ref={button} disabled={status === "loading"} onClick={() => void load(next)}>
          {status === "loading" ? "Loading activity…" : status === "error" ? "Couldn't load activity. Try again" : "Show more activity"}
        </button>
      )}
    </>
  );
}

export function ActivityTimeline({ username, initial }: { username: string; initial: InitialActivity }) {
  const root = useRef<HTMLDivElement>(null);
  return (
    <div id="activity" ref={root}>
      <h2>Contribution activity</h2>
      <Suspense fallback={<button type="button" disabled>Loading activity…</button>}>
        <Timeline username={username} initial={initial} root={root} />
      </Suspense>
    </div>
  );
}
