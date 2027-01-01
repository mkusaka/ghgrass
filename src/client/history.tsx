import { Suspense, use, useLayoutEffect, useRef, useState } from "hono/jsx/dom";

import { Avatar, useDismissMenus } from "./components";
import type { HistorySnapshot, Visit } from "./history-db";
import { changeHistory, readHistory } from "./history-db";

const formatter = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });
const loadError = "Couldn’t load history. You can still open a graph above.";
const empty = "No users yet. Open a graph to add your first user.";
const sorted = ({ users, pin }: HistorySnapshot) => [...users].sort((a, b) =>
  Number(b.username === pin) - Number(a.username === pin) || b.viewedAt - a.viewedAt,
);

function UserCard({ visit, pinned, busy, change }: {
  visit: Visit;
  pinned: boolean;
  busy: boolean;
  change: (username: string, action: "pin" | "remove") => void;
}) {
  const { username, path, viewedAt } = visit;
  const menu = useRef<HTMLDetailsElement>(null);
  const summary = useRef<HTMLElement>(null);
  const act = (action: "pin" | "remove") => {
    if (menu.current) menu.current.open = false;
    summary.current?.focus();
    change(username, action);
  };
  return (
    <li class="card" data-username={username}>
      <a class="profile" href={path}>
        <Avatar username={username} size={44} lazy />
        <span class="identity">
          <strong>{username}</strong>
          <time datetime={new Date(viewedAt).toISOString()}>Viewed {formatter.format(viewedAt)}</time>
        </span>
      </a>
      {pinned && <span class="badge">Pinned</span>}
      <details class="disclosure" ref={menu}>
        <summary ref={summary} aria-label={`Options for ${username}`}>⋯</summary>
        <div class="actions">
          <button type="button" disabled={busy} onClick={() => act("pin")}>{pinned ? "Unpin" : "Pin to launch"}</button>
          <button class="remove" type="button" disabled={busy} onClick={() => act("remove")}>Remove from history</button>
        </div>
      </details>
    </li>
  );
}

export function startHistory(launch: boolean) {
  return readHistory().then((data) => {
    const pinned = launch && data.users.find(({ username }) => username === data.pin);
    if (pinned) {
      location.replace(pinned.path);
      return "redirecting" as const;
    }
    return data;
  }).catch(() => null);
}

function HistoryCards({ initial }: { initial: HistorySnapshot | null }) {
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
    (summary || document.getElementById("username"))?.focus();
  }, [state]);

  async function change(username: string, action: "pin" | "remove") {
    if (busy || !state) return;
    setBusy(true);
    try {
      const index = sorted(state).findIndex((entry) => entry.username === username);
      await changeHistory(username, action);
      const updated = await readHistory(), users = sorted(updated);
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
        {state && sorted(state).map((visit) => (
          <UserCard key={visit.username} visit={visit} pinned={visit.username === state.pin} busy={busy} change={change} />
        ))}
      </ul>
    </div>
  );
}

const HistoryLoading = () => <p role="status">Loading your history…</p>;
type InitialHistory = ReturnType<typeof startHistory>;

function HistoryContent({ initial }: { initial: InitialHistory }) {
  const state = use(initial);
  return state === "redirecting" ? <HistoryLoading /> : <HistoryCards initial={state} />;
}

export function History({ initial }: { initial: InitialHistory }) {
  return <Suspense fallback={<HistoryLoading />}><HistoryContent initial={initial} /></Suspense>;
}
