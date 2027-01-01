import { useLayoutEffect, useRef, useState } from "hono/jsx/dom";

import { apiPath, contributionHeading, homePath, profilePath } from "../paths";
import type { Theme } from "../types";
import type { InitialActivity } from "./activity";
import { ActivityTimeline } from "./activity";
import { Avatar, useDismissMenus } from "./components";

function CopyButton({ path, label }: { path: string; label: string }) {
  const [feedback, setFeedback] = useState("");
  const timer = useRef<number | undefined>(undefined);
  useLayoutEffect(() => () => clearTimeout(timer.current), []);
  async function copy() {
    try {
      await navigator.clipboard.writeText(location.origin + path);
      setFeedback("Copied!");
    } catch {
      setFeedback("Copy failed");
    }
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setFeedback(""), 1500);
  }
  return <button type="button" onClick={copy}>{feedback || label}</button>;
}

function SearchIcon() {
  return (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M14 14l-3.5-3.5m1.4-3.6a5 5 0 1 1-10 0 5 5 0 0 1 10 0Z" />
    </svg>
  );
}

type GraphState = { phase: "loading" | "error" } | { phase: "ready"; total: number };

function readYears(value: string | null | undefined) {
  return (value ?? "").split(",").filter((year) => /^\d{4}$/.test(year)).map(Number);
}

export function Detail({ username, theme, year, width, height, activity }: {
  username: string;
  theme: Theme;
  year?: number;
  width: number;
  height: number;
  activity: InitialActivity;
}) {
  const root = useRef<HTMLDivElement>(null);
  const menu = useRef<HTMLDetailsElement>(null);
  const summary = useRef<HTMLElement>(null);
  const object = useRef<HTMLObjectElement>(null);
  const graphHeading = useRef<HTMLHeadingElement>(null);
  const blobUrl = useRef<string | undefined>(undefined);
  const svg = apiPath(username, "svg", theme, year);
  const png = apiPath(username, "png", theme, year);
  const toggle = profilePath(username, theme === "dark" ? "light" : "dark", year);
  const yearsKey = `ghgrass:years:${location.pathname}`;
  const [source, setSource] = useState(svg);
  const [graph, setGraph] = useState<GraphState>({ phase: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [years, setYears] = useState(() => {
    try { return readYears(sessionStorage.getItem(yearsKey)); } catch { return []; }
  });
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const heading = graph.phase === "ready" ? contributionHeading(graph.total, year)
    : graph.phase === "error" ? "Couldn’t load contribution graph." : "Loading contribution graph…";
  useDismissMenus(root);

  useLayoutEffect(() => {
    // Taps inside the graph stay in its document; hide its tooltip on taps outside it.
    const hide = () => object.current?.contentDocument?.getElementById("tip")?.setAttribute("visibility", "hidden");
    document.addEventListener("pointerdown", hide);
    return () => {
      document.removeEventListener("pointerdown", hide);
      if (blobUrl.current) URL.revokeObjectURL(blobUrl.current);
    };
  }, []);

  function graphLoaded() {
    const doc = object.current?.contentDocument, scroller = object.current?.parentElement;
    const metadata = doc?.getElementById("graph-metadata");
    if (!doc || !scroller || !metadata) {
      // An incomplete stream can end without the final graph metadata.
      setGraph({ phase: "error" });
      return;
    }
    // The current year is drawn whole, so its latest day is not always at the right end.
    let right = 0;
    for (const cell of doc.querySelectorAll("rect[id]")) right = Math.max(right, Number(cell.getAttribute("x")) + 10);
    scroller.scrollLeft = right - scroller.clientWidth;
    const list = metadata.getAttribute("data-years");
    setGraph({ phase: "ready", total: Number(metadata.getAttribute("data-total")) });
    setYears(readYears(list));
    try { sessionStorage.setItem(yearsKey, list ?? ""); } catch {}
  }

  function retryGraph() {
    graphHeading.current?.focus({ preventScroll: true });
    setStatus("");
    setGraph({ phase: "loading" });
    setSource(svg);
    setAttempt((n) => n + 1);
  }

  async function hardReload() {
    if (menu.current) menu.current.open = false;
    summary.current?.focus();
    setBusy(true);
    setStatus("Refreshing graph…");
    try {
      const response = await fetch(svg, { cache: "reload", headers: { "Cache-Control": "no-cache" } });
      if (!response.ok) throw new Error(`Graph request failed: ${response.status}`);
      const blob = await response.blob();
      // A streaming response can fail after its HTTP status has already been sent.
      if (!(await blob.slice(-32).text()).trimEnd().endsWith("</svg>")) throw new Error("Incomplete graph");
      const next = URL.createObjectURL(blob);
      if (blobUrl.current) URL.revokeObjectURL(blobUrl.current);
      blobUrl.current = next;
      setSource(next);
      setStatus("Graph reloaded.");
    } catch {
      setStatus("Couldn’t reload graph. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div ref={root}>
      <header class="topbar">
        <h1><a href={`https://github.com/${username}`}>{username}</a></h1>
        <details class="menu disclosure profile-menu" ref={menu}>
          <summary aria-label="Menu" ref={summary}><Avatar username={username} size={32} /></summary>
          <div class="menu-panel">
            <a href={homePath(theme)}><SearchIcon /> Open a graph</a>
            <div class="menu-sep" />
            <button type="button" onClick={() => location.reload()}>Reload</button>
            <button type="button" onClick={hardReload} disabled={busy}>Hard reload graph</button>
            <div class="menu-sep"></div>
            <a href={toggle}>{theme === "dark" ? "☀ Light" : "☾ Dark"}</a>
            <div class="menu-sep"></div>
            <CopyButton path={svg} label="Copy SVG URL" />
            <CopyButton path={png} label="Copy PNG URL" />
          </div>
        </details>
      </header>
      <p id="reload-status" role="status">{status}</p>
      <div class="graph-heading">
        <h2 ref={graphHeading} id="graph-heading" tabindex={-1} aria-live="polite" data-loading={graph.phase === "loading" ? "" : undefined}>
          {graph.phase === "loading" && <span class="graph-spinner" aria-hidden="true" />}{heading}
        </h2>
        {graph.phase === "error" && <button class="button" type="button" onClick={retryGraph} disabled={busy}>Retry graph</button>}
      </div>
      <main class="detail-main">
        <section class="graph" aria-labelledby="graph-heading" aria-busy={graph.phase === "loading" ? "true" : "false"}>
          <div>
            <object key={attempt} ref={object} onLoad={graphLoaded} onError={() => setGraph({ phase: "error" })} type="image/svg+xml" data={source} width={width} height={height}>
              {username}'s contribution graph
            </object>
          </div>
        </section>
        <nav class="year-nav" aria-label="Year">
          <a href={profilePath(username, theme)} aria-current={year === undefined ? "page" : undefined}>Last year</a>
          {years.map((option) => (
            <a key={option} href={profilePath(username, theme, option)} aria-current={option === year ? "page" : undefined}>{option}</a>
          ))}
        </nav>
        <ActivityTimeline username={username} initial={activity} />
      </main>
    </div>
  );
}
