import { render } from "hono/jsx/dom";

import { startActivity } from "./activity";
import { Detail } from "./detail";
import { History } from "./history";
import { readHistory, recordVisit, visitPath } from "./history-db";

if ("serviceWorker" in navigator) void navigator.serviceWorker.register("/sw.js").catch(console.warn);

const standalone = matchMedia("(display-mode: standalone)").matches ||
  (navigator as Navigator & { standalone?: boolean }).standalone === true;
const history = document.getElementById("history-app");
if (history) {
  const launch = standalone && "launch" in document.body.dataset;
  const initial = readHistory().then((state) => {
    if (launch) {
      const pinned = state.users.find(({ username }) => username === state.pin);
      if (pinned) location.replace(visitPath(pinned));
    }
    return state;
  }).catch(() => null);
  const theme = document.documentElement.dataset.theme === "dark" ? "dark" : "light";
  render(<History initial={initial} theme={theme} canPin={standalone} />, history);
}

const detail = document.getElementById("detail-app");
const { username, theme, year, width, height } = detail?.dataset ?? {};
if (detail && username && (theme === "light" || theme === "dark")) {
  const selectedYear = year ? Number(year) : undefined;
  const activity = startActivity(username, selectedYear);
  const path = location.pathname + location.search;
  void recordVisit({ username, path, viewedAt: Date.now() }).catch(console.warn);
  render(<Detail username={username} theme={theme} year={selectedYear} width={Number(width)} height={Number(height)} activity={activity} />, detail);
}
