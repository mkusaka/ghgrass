import { useLayoutEffect, useRef, useState } from "hono/jsx/dom";

import { ProfileTitle } from "../header";
import { Icon } from "../icons";
import { apiPath, contributionHeading, homePath, profilePath } from "../paths";
import type { Theme } from "../types";
import type { InitialActivity } from "./activity";
import { ActivityTimeline } from "./activity";
import { Avatar, useDismissMenus } from "./components";

import { Toaster, useToast } from "./toast";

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
  // A refresh is either fetching the SVG or waiting for its blob document to load.
  const refresh = useRef<"fetching" | { url: string } | null>(null);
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
  const { toast, notify } = useToast();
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

  function finishRefresh(success: boolean) {
    refresh.current = null;
    setBusy(false);
    if (success) notify("Graph refreshed.");
    else notify("Couldn’t refresh graph. Try again.", "error");
  }

  function isRefreshedGraph() {
    const pending = refresh.current;
    return !!pending && pending !== "fetching" && object.current?.data === pending.url;
  }

  function graphFailed() {
    setGraph({ phase: "error" });
    if (isRefreshedGraph()) finishRefresh(false);
  }

  function graphLoaded() {
    const doc = object.current?.contentDocument, scroller = object.current?.parentElement;
    const metadata = doc?.getElementById("graph-metadata");
    if (!doc || !scroller || !metadata) {
      // An incomplete stream can end without the final graph metadata.
      graphFailed();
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
    if (isRefreshedGraph()) finishRefresh(true);
  }

  function retryGraph() {
    graphHeading.current?.focus({ preventScroll: true });
    setGraph({ phase: "loading" });
    setSource(svg);
    setAttempt((n) => n + 1);
  }

  async function copyUrl(path: string, format: "SVG" | "PNG") {
    if (menu.current) menu.current.open = false;
    summary.current?.focus();
    try {
      await navigator.clipboard.writeText(location.origin + path);
      notify(`${format} URL copied.`);
    } catch {
      notify(`Couldn’t copy ${format} URL.`, "error");
    }
  }

  async function refreshGraph() {
    if (refresh.current) return;
    refresh.current = "fetching";
    setBusy(true);
    try {
      const response = await fetch(svg, { cache: "reload", headers: { "Cache-Control": "no-cache" } });
      if (!response.ok) throw new Error(`Graph request failed: ${response.status}`);
      const blob = await response.blob();
      // A streaming response can fail after its HTTP status has already been sent.
      if (!(await blob.slice(-32).text()).trimEnd().endsWith("</svg>")) throw new Error("Incomplete graph");
      const next = URL.createObjectURL(blob);
      if (blobUrl.current) URL.revokeObjectURL(blobUrl.current);
      blobUrl.current = next;
      refresh.current = { url: next };
      setSource(next);
    } catch {
      finishRefresh(false);
    }
  }

  return (
    <div ref={root}>
      <header class="topbar">
        <ProfileTitle username={username} theme={theme} />
        <div class="profile-actions">
          <button class="button refresh-graph" type="button" onClick={refreshGraph} aria-label="Refresh graph" title="Refresh graph" aria-disabled={busy ? "true" : undefined} aria-busy={busy ? "true" : undefined}>
            <Icon name="refresh" />
          </button>
          <details class="menu disclosure profile-menu" ref={menu}>
            <summary aria-label="Menu" ref={summary}><Avatar username={username} size={32} /></summary>
            <div class="menu-panel">
              <a href={homePath(theme)}><Icon name="search" /> Open a graph</a>
              <a href={toggle}><Icon name={theme === "dark" ? "sun" : "moon"} /> {theme === "dark" ? "Light" : "Dark"}</a>
              <div class="menu-sep" />
              <button type="button" onClick={() => void copyUrl(svg, "SVG")}><Icon name="copy" /> Copy SVG URL</button>
              <button type="button" onClick={() => void copyUrl(png, "PNG")}><Icon name="copy" /> Copy PNG URL</button>
            </div>
          </details>
        </div>
      </header>
      <div class="graph-heading">
        <h2 ref={graphHeading} id="graph-heading" tabindex={-1} aria-live="polite" data-loading={graph.phase === "loading" ? "" : undefined}>
          {graph.phase === "loading" && <span class="graph-spinner" aria-hidden="true" />}{heading}
        </h2>
        {graph.phase === "error" && <button class="button" type="button" onClick={retryGraph} disabled={busy}><Icon name="refresh" /> Retry graph</button>}
      </div>
      <main class="detail-main">
        <section class="graph" aria-labelledby="graph-heading" aria-busy={graph.phase === "loading" ? "true" : "false"}>
          <div>
            <object key={attempt} ref={object} onLoad={graphLoaded} onError={graphFailed} type="image/svg+xml" data={source} width={width} height={height}>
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
      <Toaster toast={toast} />
    </div>
  );
}
