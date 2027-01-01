import { render } from "hono/jsx/dom";

import { startActivity } from "./activity";
import { Detail } from "./detail";
import { History, startHistory } from "./history";
import { recordVisit } from "./history-db";

if ("serviceWorker" in navigator) void navigator.serviceWorker.register("/sw.js").catch(console.warn);

const history = document.getElementById("history-app");
if (history) {
  const initial = startHistory("launch" in history.dataset);
  render(<History initial={initial} />, history);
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
