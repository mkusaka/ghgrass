import { useLayoutEffect, useRef, useState } from "hono/jsx/dom";

import { apiPath, contributionHeading } from "../paths";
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
  const blobUrl = useRef<string | undefined>(undefined);
  const svg = apiPath(username, "svg", theme, year);
  const png = apiPath(username, "png", theme, year);
  const toggle = apiPath(username, undefined, theme === "dark" ? "light" : "dark", year);
  const yearsKey = `ghgrass:years:${location.pathname}`;
  const [source, setSource] = useState(svg);
  const [total, setTotal] = useState<number>();
  const [years, setYears] = useState(() => {
    try { return readYears(sessionStorage.getItem(yearsKey)); } catch { return []; }
  });
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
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
    if (!doc || !scroller) return;
    // The current year is drawn whole, so its latest day is not always at the right end.
    let right = 0;
    for (const cell of doc.querySelectorAll("rect[id]")) right = Math.max(right, Number(cell.getAttribute("x")) + 10);
    scroller.scrollLeft = right - scroller.clientWidth;
    const metadata = doc.getElementById("graph-metadata");
    if (!metadata) return;
    const list = metadata.getAttribute("data-years");
    setTotal(Number(metadata.getAttribute("data-total")));
    setYears(readYears(list));
    try { sessionStorage.setItem(yearsKey, list ?? ""); } catch {}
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
      <header>
        <h1><a href={`https://github.com/${username}`}>{username}</a></h1>
        <a class="history-link" href="/history">Viewed users</a>
        <details class="menu disclosure" ref={menu}>
          <summary aria-label="Menu" ref={summary}><Avatar username={username} size={30} /></summary>
          <div class="menu-panel">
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
      <h2>{total === undefined ? "" : contributionHeading(total, year)}</h2>
      <main>
        <section class="graph">
          <div>
            <object ref={object} onLoad={graphLoaded} type="image/svg+xml" data={source} width={width} height={height}>
              {username}'s contribution graph
            </object>
          </div>
        </section>
        <nav aria-label="Year">
          <a href={apiPath(username, undefined, theme)} aria-current={year === undefined ? "page" : undefined}>Last year</a>
          {years.map((option) => (
            <a key={option} href={apiPath(username, undefined, theme, option)} aria-current={option === year ? "page" : undefined}>{option}</a>
          ))}
        </nav>
        <ActivityTimeline username={username} initial={activity} />
      </main>
    </div>
  );
}
