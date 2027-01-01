import { Suspense, use, useLayoutEffect, useRef, useState } from "hono/jsx/dom";

import type { Theme } from "../types";
import { Avatar, useDismissMenus } from "./components";
import type { HistorySnapshot, Visit } from "./history-db";
import { changeHistory, readHistory, visitPath } from "./history-db";

const formatter = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });
const loadError = "Couldn’t load history.";
const empty = "No users yet. Open a graph to add your first user.";
const sorted = ({ users, pin }: HistorySnapshot, canPin: boolean) => [...users].sort((a, b) =>
  (canPin ? Number(b.username === pin) - Number(a.username === pin) : 0) || b.viewedAt - a.viewedAt,
);

function UserCard({ visit, theme, canPin, pinned, busy, change }: {
  visit: Visit;
  theme: Theme;
  canPin: boolean;
  pinned: boolean;
  busy: boolean;
  change: (username: string, action: "pin" | "remove") => void;
}) {
  const { username, viewedAt } = visit;
  const menu = useRef<HTMLDetailsElement>(null);
  const summary = useRef<HTMLElement>(null);
  const act = (action: "pin" | "remove") => {
    if (menu.current) menu.current.open = false;
    summary.current?.focus();
    change(username, action);
  };
  return (
    <li class="card" data-username={username}>
      <a class="profile" href={visitPath(visit, theme)}>
        <Avatar username={username} size={36} lazy />
        <span class="identity">
          <strong>{username}</strong>
          <time datetime={new Date(viewedAt).toISOString()}>Viewed {formatter.format(viewedAt)}</time>
        </span>
      </a>
      {pinned && <span class="badge">Pinned</span>}
      <details class="menu disclosure" ref={menu}>
        <summary ref={summary} aria-label={`Options for ${username}`}>⋯</summary>
        <div class="menu-panel">
          {canPin && <button type="button" disabled={busy} onClick={() => act("pin")}>{pinned ? "Unpin" : "Pin to launch"}</button>}
          <button class="remove" type="button" disabled={busy} onClick={() => act("remove")}>Remove from history</button>
        </div>
      </details>
    </li>
  );
}

type HistoryOptions = { theme: Theme; canPin: boolean };

function HistoryCards({ initial, theme, canPin }: HistoryOptions & { initial: HistorySnapshot | null }) {
  const [state, setState] = useState(initial);
  const [notice, setNotice] = useState(initial ? initial.users.length ? "" : empty : loadError);
  const [showNotice, setShowNotice] = useState(true);
  const [busy, setBusy] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const focus = useRef<{ username?: string } | null>(null);
  useDismissMenus(root);

  useLayoutEffect(() => {
    // A restored page may be showing an older snapshot than IndexedDB now has.
    async function restored(event: PageTransitionEvent) {
      if (!event.persisted) return;
      setShowNotice(true);
      try {
        const data = await readHistory();
        setState(data);
        setNotice(data.users.length ? "" : empty);
      } catch {
        setNotice(loadError);
      }
    }
    window.addEventListener("pageshow", restored);
    return () => window.removeEventListener("pageshow", restored);
  }, []);

  useLayoutEffect(() => {
    const target = focus.current;
    if (!target) return;
    focus.current = null;
    const summary = target.username && root.current?.querySelector<HTMLElement>(`[data-username="${target.username}"] summary`);
    (summary || document.getElementById("viewed-users"))?.focus();
  }, [state]);

  async function change(username: string, action: "pin" | "remove") {
    if (busy || !state) return;
    setBusy(true);
    try {
      const index = sorted(state, canPin).findIndex((entry) => entry.username === username);
      await changeHistory(username, action);
      const updated = await readHistory(), users = sorted(updated, canPin);
      focus.current = { username: action === "remove" ? users[Math.min(index, users.length - 1)]?.username : username };
      const message = action === "remove" ? `Removed ${username}.` : updated.pin === username ? `Pinned ${username}.` : `Unpinned ${username}.`;
      setState(updated);
      setShowNotice(!users.length);
      setNotice(users.length ? message : `${message} No users yet.`);
    } catch {
      setShowNotice(true);
      setNotice("Couldn’t update history. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div ref={root}>
      <p id="history-status" role="status" class={showNotice ? undefined : "visually-hidden"}>{notice}</p>
      <ul id="users">
        {state && sorted(state, canPin).map((visit) => (
          <UserCard key={visit.username} visit={visit} theme={theme} canPin={canPin} pinned={canPin && visit.username === state.pin} busy={busy} change={change} />
        ))}
      </ul>
    </div>
  );
}

type HistoryProps = HistoryOptions & { initial: Promise<HistorySnapshot | null> };

function HistoryContent({ initial, ...options }: HistoryProps) {
  return <HistoryCards {...options} initial={use(initial)} />;
}

export function History(props: HistoryProps) {
  return <Suspense fallback={<p role="status">Loading your history…</p>}><HistoryContent {...props} /></Suspense>;
}
