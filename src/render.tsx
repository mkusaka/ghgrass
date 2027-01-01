import { glyphs } from "./glyphs";
import { themes } from "./themes";
import type { Day, Theme } from "./types";

// Measurements from github.com's ContributionCalendar markup.
const CELL = 10;
const PITCH = CELL + 3; // border-spacing: 3px
const RADIUS = 2;
const GRID_X = 31; // 28px label column + spacing
const GRID_Y = 16; // 13px month row + spacing
const LEGEND_GAP = 8;
// ponytail: fixed width for "More" instead of font metrics; tweak if the system font
// renders it noticeably wider.
const MORE_WIDTH = 30;
const FONT = `-apple-system, BlinkMacSystemFont, "Segoe UI", "Noto Sans", Helvetica, Arial, sans-serif`;

const DAY_MS = 86_400_000;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAY_LABELS: [number, string][] = [
  [1, "Mon"],
  [3, "Wed"],
  [5, "Fri"],
];

const escapeXml = (text: string) =>
  text.replace(
    /[<>&"']/g,
    (char) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&apos;" })[char]!,
  );

const toMs = (date: string) => Date.parse(`${date}T00:00:00Z`);

export function tooltip({ date, count }: Day) {
  const d = new Date(toMs(date));
  const when = `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}`;
  if (count === 0) return `No contributions on ${when}`;
  return `${count} contribution${count === 1 ? "" : "s"} on ${when}`;
}

// Runs when the SVG is opened directly or embedded by the HTML page (<img> never runs
// scripts). Shows a
// GitHub-style tooltip on hover or tap instead of the slow, touch-less native <title>,
// above the cell, or below it when there is no room at the top of the image.
const TOOLTIP_SCRIPT = `<![CDATA[
const tip = document.getElementById("tip"), svg = tip.ownerSVGElement;
const [bg, arrow, label] = tip.children, width = +svg.getAttribute("width");
for (const title of document.querySelectorAll("rect > title")) {
  title.parentNode.dataset.tip = title.textContent;
  title.remove();
}
const hide = () => tip.setAttribute("visibility", "hidden");
const show = (cell) => {
  label.textContent = cell.dataset.tip;
  const w = label.getComputedTextLength() + 16, h = 26;
  const cx = +cell.getAttribute("x") + 4.5, top = +cell.getAttribute("y") - 0.5;
  const below = top - h - 5 < 0, y = below ? top + 15 : top - h - 5;
  const x = Math.min(Math.max(cx - w / 2, 0), width - w);
  bg.setAttribute("x", x); bg.setAttribute("y", y);
  bg.setAttribute("width", w); bg.setAttribute("height", h);
  label.setAttribute("x", x + 8); label.setAttribute("y", y + 17);
  const edge = below ? y : y + h, tipY = below ? y - 5 : y + h + 5;
  arrow.setAttribute("d", "M" + (cx - 5) + " " + edge + "L" + cx + " " + tipY + "L" + (cx + 5) + " " + edge + "Z");
  tip.setAttribute("visibility", "visible");
};
document.addEventListener("pointerover", (e) => (e.target.dataset && e.target.dataset.tip ? show(e.target) : hide()));
// A touch pointer "leaves" right after every tap; keep the tooltip until the next tap.
svg.addEventListener("pointerleave", (e) => e.pointerType === "mouse" && hide());
]]>`;

type Text = { x: number; y: number; text: string; end?: boolean };
type Cell = { x: number; y: number; level: number };
export type Layout = ReturnType<typeof createLayout>;

/**
 * Positions of GitHub's graph, shared by SVG and PNG. `first` is the first day (UTC
 * midnight, from yearRange): a Sunday followed by 53 weeks, or January 1 of `year`, which
 * is always drawn whole. So coordinates depend on dates only, never on which days have arrived.
 */
export function createLayout(first: number, year?: number) {
  const weekday = new Date(first).getUTCDay();
  const start = first - weekday * DAY_MS;
  // 54 for a leap year starting on a Saturday.
  const weeks = year === undefined ? 53 : Math.ceil((weekday + (Date.UTC(year + 1, 0, 1) - first) / DAY_MS) / 7);
  const width = GRID_X + weeks * PITCH - 3;
  const legendY = GRID_Y + 7 * PITCH - 3 + LEGEND_GAP;
  const height = legendY + CELL;
  const texts: Text[] = [];

  // A month label sits over the first week whose Sunday falls in that month,
  // and is skipped when the month spans a single column (as on GitHub), which also
  // keeps a label for the last column from overflowing the image.
  const monthOf = (week: number) => new Date(Math.max(first, start + week * 7 * DAY_MS)).getUTCMonth();
  for (let week = 0; week < weeks; week++) {
    const month = monthOf(week);
    if (week > 0 && monthOf(week - 1) === month) continue;
    if (week + 1 >= weeks || monthOf(week + 1) !== month) continue;
    texts.push({ x: GRID_X + week * PITCH, y: 10, text: MONTHS[month]! });
  }
  for (const [row, text] of DAY_LABELS) texts.push({ x: 0, y: GRID_Y + row * PITCH + 9, text });

  const legend: Cell[] = [];
  const legendEnd = width - MORE_WIDTH;
  for (const level of [0, 1, 2, 3, 4]) {
    legend.push({ x: legendEnd - (5 - level) * (CELL + 4), y: legendY, level });
  }
  texts.push({ x: legendEnd - 5 * (CELL + 4) - 4, y: legendY + 9, text: "Less", end: true });
  texts.push({ x: legendEnd, y: legendY + 9, text: "More" });

  const position = (date: string) => {
    const offset = Math.round((toMs(date) - start) / DAY_MS);
    return { x: GRID_X + Math.floor(offset / 7) * PITCH, y: GRID_Y + (offset % 7) * PITCH };
  };
  return { width, height, texts, legend, position };
}

/** GitHub's "in the last year" total: from the same date a year before the last day. */
export function lastYearTotal(days: Day[]) {
  const last = days.at(-1)?.date ?? "";
  const yearAgo = `${Number(last.slice(0, 4)) - 1}${last.slice(4)}`;
  return days.reduce((sum, day) => (day.date >= yearAgo ? sum + day.count : sum), 0);
}

const period = (year?: number) => (year === undefined ? "in the last year" : `in ${year}`);
const heading = (total: number, year?: number) =>
  `${total.toLocaleString("en-US")} contribution${total === 1 ? "" : "s"} ${period(year)}`;

/** The canonical URL path of a graph (or, without `image`, its page). */
export function apiPath(username: string, image: "svg" | "png" | undefined, theme: Theme, year?: number) {
  const query = [theme === "dark" && "theme=dark", year !== undefined && `year=${year}`].filter(Boolean).join("&");
  return `/api/${username}${image ? `.${image}` : ""}${query && `?${query}`}`;
}

type CellProps = { x: number; y: number; theme: Theme; level: number; day?: Day };

// Cells fade in with one of 20 delays picked by date, so they appear in a scattered but
// stable order (the output stays cacheable). Pure CSS: it runs in <img> and <object> too.
const FADE_STEPS = 20;
const fadeClass = (date: string) =>
  `g a${(Math.imul(Math.round(toMs(date) / DAY_MS), 2654435761) >>> 16) % FADE_STEPS}`;
const FADE_CSS =
  "@media (prefers-reduced-motion:no-preference){@keyframes f{from{opacity:0}}.g{animation:f .4s backwards}" +
  Array.from({ length: FADE_STEPS }, (_, i) => `.a${i}{animation-delay:${i * 60}ms}`).join("") +
  "}";

// Inset by half the stroke so the 1px border stays inside the cell, like GitHub's outline.
function GrassCell({ day, x, y, theme, level }: CellProps) {
  return (
    <rect
      id={day && `d-${day.date}`}
      class={day && fadeClass(day.date)}
      x={x + 0.5}
      y={y + 0.5}
      width={CELL - 1}
      height={CELL - 1}
      rx={RADIUS}
      ry={RADIUS}
      fill={themes[theme].levels[level]}
    >
      {day && <title>{tooltip(day)}</title>}
    </rect>
  );
}

export function GrassChunk({ days, layout, theme }: { days: Day[]; layout: Layout; theme: Theme }) {
  return (
    <>
      {days.map((day) => (
        <GrassCell {...layout.position(day.date)} day={day} level={day.level} theme={theme} />
      ))}
    </>
  );
}

export function GraphLabels({ layout, theme }: { layout: Layout; theme: Theme }) {
  return (
    <g font-family={FONT} font-size="12" fill={themes[theme].text}>
      {layout.texts.map(({ x, y, text, end }) => (
        <text x={x} y={y} text-anchor={end ? "end" : undefined}>{text}</text>
      ))}
    </g>
  );
}

export function GraphLegend({ layout, theme }: { layout: Layout; theme: Theme }) {
  return (
    <>
      {layout.legend.map((cell) => (
        <GrassCell {...cell} theme={theme} />
      ))}
    </>
  );
}

/** CSS that moves cells whose provisional level changed to their final one. */
export function FinalStyles({ levels, theme }: { levels: Map<number, string[]>; theme: Theme }) {
  const css = [...levels]
    .map(([level, dates]) => `${dates.map((date) => `#d-${date}`).join(",")}{fill:${themes[theme].levels[level]}}`)
    .join("");
  return css ? <style dangerouslySetInnerHTML={{ __html: css }} /> : <></>;
}

export function GraphMetadata({ total, years }: { total: number; years: number[] }) {
  return <metadata id="graph-metadata" data-total={total} data-years={years.join(",")} />;
}

export function GraphTooltip({ theme }: { theme: Theme }) {
  const fill = themes[theme].tooltip;
  return (
    <>
      <g id="tip" visibility="hidden" pointer-events="none" font-family={FONT} font-size="12">
        <rect rx="6" fill={fill} />
        <path fill={fill} />
        <text fill="#ffffff" />
      </g>
      <script dangerouslySetInnerHTML={{ __html: TOOLTIP_SCRIPT }} />
    </>
  );
}

/** The SVG up to the cells: root tag, labels, legend, and the open cell group. */
export function svgHeader(layout: Layout, theme: Theme) {
  const { width, height } = layout;
  const colors = themes[theme];
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" version="1.1" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">\n` +
    `<style>${FADE_CSS}</style>\n` +
    String(<GraphLabels layout={layout} theme={theme} />) +
    `\n<g stroke="${colors.border}" stroke-opacity="${colors.borderOpacity}" stroke-width="1" shape-rendering="geometricPrecision">` +
    String(<GraphLegend layout={layout} theme={theme} />)
  );
}

/** Everything after the last chunk. */
export const svgFooter = (total: number, levels: Map<number, string[]>, theme: Theme, years: number[]) =>
  `</g>\n${<FinalStyles levels={levels} theme={theme} />}${<GraphMetadata total={total} years={years} />}${<GraphTooltip theme={theme} />}\n</svg>`;

/** Renders days (sorted, starting on `start`) as GitHub's contribution graph. */
export function renderSvg(
  days: Day[],
  theme: Theme,
  start = toMs(days[0]?.date ?? "1970-01-04"),
  year?: number,
  years: number[] = [],
) {
  const layout = createLayout(start, year);
  return (
    svgHeader(layout, theme) +
    String(<GrassChunk days={days} layout={layout} theme={theme} />) +
    svgFooter(lastYearTotal(days), new Map(), theme, years)
  );
}

// A 2x2 grid of contribution cells.
const FAVICON = `data:image/svg+xml,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16">${themes.light.levels
    .slice(1)
    .map((fill, i) => `<rect x="${(i % 2) * 8 + 0.5}" y="${Math.floor(i / 2) * 8 + 0.5}" width="7" height="7" rx="1.5" fill="${fill}"/>`)
    .join("")}</svg>`,
)}`;

const HTML_SCRIPT = `
const nav = document.querySelector("nav"), query = new URLSearchParams(location.search);
const selected = query.get("year");
function showYears(years) {
  const links = years.split(",").filter(Boolean).map((year) => {
    const link = document.createElement("a");
    query.delete("year");
    query.append("year", year);
    link.href = "?" + query;
    link.textContent = year;
    if (year === selected) link.setAttribute("aria-current", "page");
    return link;
  });
  nav.replaceChildren(nav.firstElementChild, ...links);
  nav.style.visibility = "visible";
}
// The graph's metadata carries the years, but keeping them across pages means clicking
// another year does not hide the whole year list while the next graph loads.
const yearsKey = "ghgrass:years:" + location.pathname;
try {
  const cached = sessionStorage.getItem(yearsKey);
  if (cached !== null) showYears(cached);
} catch {}
function loaded(graph) {
  const doc = graph.contentDocument, scroller = graph.parentNode;
  // The current year is drawn whole, so its latest day is not always at the right end.
  const right = Math.max(0, ...[...(doc?.querySelectorAll("rect[id]") ?? [])].map((cell) => +cell.getAttribute("x") + 10));
  scroller.scrollLeft = right - scroller.clientWidth;
  // The SVG carries the total and the years, so the page itself needs no data.
  const data = doc?.getElementById("graph-metadata")?.dataset;
  if (!data) return;
  const h2 = document.querySelector("h2");
  h2.textContent =
    \`\${Number(data.total).toLocaleString("en-US")} contribution\${data.total === "1" ? "" : "s"} \${h2.dataset.period}\`;
  showYears(data.years);
  try {
    sessionStorage.setItem(yearsKey, data.years);
  } catch {}
}
const activity = document.getElementById("activity");
async function showActivity(button) {
  const before = button.previousElementSibling, focused = document.activeElement === button;
  button.disabled = true;
  button.textContent = "Loading activity…";
  try {
    const response = await fetch(location.pathname + "/activity?month=" + button.dataset.month);
    if (!response.ok) throw new Error(response.status);
    button.outerHTML = await response.text();
    if (focused) before.nextElementSibling.focus({ preventScroll: true });
  } catch {
    button.disabled = false;
    button.textContent = "Couldn't load activity. Try again";
  }
}
activity.addEventListener("click", (event) => {
  const button = event.target.closest("button");
  if (button) showActivity(button);
});
{
  // The latest month (UTC) of the selected year.
  const button = activity.querySelector("button"), now = new Date().toISOString().slice(0, 7);
  const year = new URLSearchParams(location.search).get("year");
  button.dataset.month = year && year < now.slice(0, 4) ? year + "-12" : now;
  showActivity(button);
}
for (const button of document.querySelectorAll("button[data-url]")) {
  const label = button.textContent;
  button.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(button.dataset.url);
      button.textContent = "Copied!";
    } catch {
      button.textContent = "Copy failed";
    }
    setTimeout(() => (button.textContent = label), 1500);
  });
}
const menu = document.querySelector("details.menu");
document.addEventListener("click", (event) => {
  if (menu.open && !menu.contains(event.target)) menu.open = false;
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && menu.open) {
    menu.open = false;
    menu.querySelector("summary").focus();
  }
});
// Taps inside the graph stay in its document; hide its tooltip on taps outside it.
document.addEventListener("pointerdown", () =>
  document.querySelector("object").contentDocument?.getElementById("tip")?.setAttribute("visibility", "hidden"));
`;

/**
 * A phone-sized page that scrolls sideways to the latest week, as on GitHub. It embeds
 * the SVG URL rather than the SVG, so the page needs no data and shares the SVG's cache.
 */
export function renderHtml(username: string, theme: Theme, origin: string, year?: number) {
  const svgUrl = apiPath(username, "svg", theme, year);
  const pngUrl = apiPath(username, "png", theme, year);
  // A plain link to the other theme's canonical page, so each theme stays cacheable.
  const toggle =
    theme === "dark"
      ? [apiPath(username, undefined, "light", year), "☀ Light"]
      : [apiPath(username, undefined, "dark", year), "☾ Dark"];
  const colors = themes[theme];
  // Reserves the graph's space while it loads; only the year affects the size.
  const { width, height } = createLayout(Date.UTC(year ?? 1970, 0, 1), year);
  const css = `html{background:${colors.page}}body{max-width:900px;margin:0 auto;padding:16px;background:${colors.page}}header{display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px}h1{margin:0;font:600 20px/24px ${FONT}}h2{margin:0 0 8px;min-height:24px;font:400 16px/24px ${FONT};color:${colors.heading}}a,button{font:12px ${FONT};color:${colors.text};text-decoration:none;white-space:nowrap}h1 a{font:inherit;color:${colors.heading};white-space:normal;overflow-wrap:anywhere}h1 a:hover{text-decoration:underline}main{display:grid;grid-template:auto 1fr/minmax(0,max-content) minmax(88px,1fr);gap:24px}section{min-width:0;padding:12px 16px 16px;border:1px solid ${colors.box};border-radius:6px}section>div{overflow-x:auto}object{display:block}nav{display:flex;flex-direction:column;grid-area:1/2/3}nav a{padding:8px 16px;border-radius:6px}nav a[aria-current]{background:${colors.accent};color:#fff}.menu{position:relative}.menu>summary{display:flex;align-items:center;justify-content:center;box-sizing:border-box;width:32px;height:32px;border:1px solid ${colors.box};border-radius:50%;cursor:pointer;list-style:none}.menu>summary::-webkit-details-marker{display:none}.menu>summary:focus-visible{outline:2px solid ${colors.accent};outline-offset:2px}.avatar{display:grid;place-items:center;width:100%;height:100%;overflow:hidden;border-radius:50%;background:${colors.accent};color:#fff;font:600 14px ${FONT}}.avatar img{width:100%;height:100%;object-fit:cover}.menu-panel{position:absolute;right:0;top:calc(100% + 8px);z-index:10;min-width:220px;padding:8px 0;border:1px solid ${colors.box};border-radius:12px;background:${colors.page};box-shadow:0 8px 24px #8c959f40}.menu-panel a,.menu-panel button{display:flex;align-items:center;box-sizing:border-box;gap:8px;width:100%;padding:8px 16px;border:0;border-radius:0;background:none;color:${colors.heading};font:14px ${FONT};text-align:left;cursor:pointer;white-space:nowrap}.menu-panel a:hover,.menu-panel button:hover{background:${colors.box}33}.menu-panel a:focus-visible,.menu-panel button:focus-visible{outline:2px solid ${colors.accent};outline-offset:-2px}.menu-sep{height:1px;margin:8px 0;background:${colors.box}}@media(max-width:900px){main{display:flex;flex-direction:column;gap:12px}nav{flex-direction:row;overflow-x:auto}}` +
    // No width of its own, so that the graph alone sizes the column.
    `#activity{width:0;min-width:100%;font:14px/21px ${FONT};color:${colors.heading}}#activity h2{margin:12px 0 8px}#activity a{font:inherit;color:${colors.link};white-space:normal;overflow-wrap:anywhere}#activity a:hover{text-decoration:underline}#activity a.muted{font-size:12px;color:${colors.text}}#activity small{font-size:12px;color:${colors.text}}article{outline:none}article h3{display:flex;align-items:center;gap:4px;margin:0;padding:8px 0;font:600 12px/18px ${FONT}}article h3 small{font-weight:400}article h3:after{content:"";flex:1;margin-left:12px;border-top:1px solid ${colors.box}}article details,article p{margin:0 0 0 8px;padding:8px 0 16px 20px;border-left:2px solid ${colors.box}}summary{font-size:16px;line-height:24px;cursor:pointer;overflow-wrap:anywhere}article details details{margin:0;padding:0;border-left:0}article details details>summary{display:flex;align-items:center;gap:12px;font-size:14px;line-height:21px}article details details>summary .name{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}article details details>summary small{flex:none}article .states{flex:none;font-size:12px;color:${colors.text}}#activity .state{display:inline-block;min-width:16px;padding:0 5px;border-radius:999px;color:#fff;font-size:12px;font-weight:600;line-height:18px;text-align:center}#activity .state.open{background:${colors.open}}#activity .state.merged{background:${colors.merged}}#activity .state.closed{background:${colors.closed}}#activity .icon{width:16px;height:16px;flex:none;fill:currentColor}#activity .icon.open{color:${colors.open}}#activity .icon.merged{color:${colors.merged}}#activity .icon.closed{color:${colors.closed}}#activity .icon.muted{color:${colors.text}}article .contribution{display:flex;align-items:flex-start;gap:6px;min-width:0}article ul{margin:0;padding:0;list-style:none}article li{display:flex;justify-content:space-between;align-items:center;gap:12px;padding-top:4px}article li>small{flex:none}article i{flex:none;width:112px}article u{display:block;height:8px;border-radius:4px;background:${colors.levels[3]}}article b{display:inline-block;width:10px;height:10px;border-radius:50%}` +
    `#activity>button{appearance:none;box-sizing:border-box;width:100%;min-height:38px;margin:24px 0 16px;padding:8px 12px;border:1px solid ${colors.box};border-radius:6px;background:transparent;color:${colors.link};font:600 12px/18px ${FONT};white-space:normal;cursor:pointer}` +
    `#activity>button:enabled:hover{background:${colors.box}33}#activity>button:focus-visible{outline:2px solid ${colors.link};outline-offset:-3px}#activity>button:disabled{color:${colors.text};cursor:default}`;
  return `<!doctype html>${(
    <html lang="en">
      <meta charset="utf-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <title>{username}'s contributions</title>
      <link rel="icon" href={FAVICON} />
      <meta property="og:title" content={`${username}'s contributions`} />
      <meta property="og:description" content={`${username}'s GitHub contribution graph ${year ?? "for the last year"}`} />
      <meta property="og:type" content="website" />
      <meta property="og:site_name" content="ghgrass" />
      <meta property="og:image" content={origin + pngUrl} />
      <meta name="twitter:card" content="summary_large_image" />
      <style dangerouslySetInnerHTML={{ __html: css }} />
      <header>
        <h1><a href={`https://github.com/${username}`}>{username}</a></h1>
        <details class="menu">
          <summary aria-label="Menu">
            <span class="avatar" aria-hidden="true">
              <span>{username[0]!.toUpperCase()}</span>
              <img
                src={`https://github.com/${username}.png?size=64`}
                alt=""
                width={30}
                height={30}
                referrerpolicy="no-referrer"
                hidden
                onload="this.previousElementSibling.hidden = true; this.hidden = false"
              />
            </span>
          </summary>
          <div class="menu-panel">
            <a href={toggle[0]}>{toggle[1]}</a>
            <div class="menu-sep"></div>
            <button type="button" data-url={origin + svgUrl}>Copy SVG URL</button>
            <button type="button" data-url={origin + pngUrl}>Copy PNG URL</button>
          </div>
        </details>
      </header>
      <h2 data-period={period(year)}></h2>
      <main>
        <section>
          <div>
            <object type="image/svg+xml" data={svgUrl} width={width} height={height} onload="loaded(this)">{username}'s contribution graph</object>
          </div>
        </section>
        <nav aria-label="Year" style="visibility:hidden">
          <a href={apiPath(username, undefined, theme)} aria-current={year === undefined ? "page" : undefined}>Last year</a>
        </nav>
        <div id="activity">
          <h2>Contribution activity</h2>
          <button type="button" disabled>Loading activity…</button>
        </div>
      </main>
      <script dangerouslySetInnerHTML={{ __html: HTML_SCRIPT }} />
    </html>
  )}`;
}

// Link previews (Slack, X, ...) can't show SVG, so og:image is this PNG: the HTML page's
// heading and graph at 2x. Written by hand with prerendered glyphs, as a real rasterizer
// costs more CPU than the Workers free plan allows. ponytail: no kerning or cell borders.
const PNG_SCALE = 2;
const PNG_PADDING = 16;
const HEADING_HEIGHT = 32; // 24px line + 8px margin, as on the HTML page
const HEADING_BASELINE = 18;

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n >>> 0;
});
const crc32 = (bytes: Uint8Array) => {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = CRC_TABLE[(crc ^ byte) & 0xff]! ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
};

function chunk(type: string, data: Uint8Array) {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  out.set(new TextEncoder().encode(type), 4);
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

const alphaCache = new Map<string, Uint8Array>();
const alphaOf = (data: string) => {
  let alpha = alphaCache.get(data);
  if (!alpha) alphaCache.set(data, (alpha = Uint8Array.from(atob(data), (c) => c.charCodeAt(0))));
  return alpha;
};

// Text is antialiased against the page background in this many steps per text color.
const TEXT_SHADES = 16;

/**
 * Renders the HTML page's heading and graph for days (sorted, starting on `start`) as a PNG.
 * It is indexed color (1 byte per pixel) to keep compression, most of the CPU time, small.
 */
export async function renderPng(days: Day[], theme: Theme, start: number, year?: number) {
  const colors = themes[theme];
  const graph = createLayout(start, year);
  const total = lastYearTotal(days);
  const scale = (n: number) => Math.round(n * PNG_SCALE);
  const left = PNG_PADDING;
  const top = PNG_PADDING + HEADING_HEIGHT;
  const width = scale(graph.width + 2 * PNG_PADDING);
  const height = scale(top + graph.height + PNG_PADDING);
  const row = width + 1; // filter byte + palette indexes

  // Palette: the page, the 5 levels, then the shades of each text color over the page.
  const page = rgb(colors.page);
  const textColors = [colors.heading, colors.text];
  const palette = [page, ...colors.levels.map(rgb)];
  for (const color of textColors.map(rgb)) {
    for (let shade = 1; shade <= TEXT_SHADES; shade++) {
      const a = shade / TEXT_SHADES;
      palette.push(page.map((p, i) => Math.round(p * (1 - a) + color[i]! * a)));
    }
  }
  const textIndex = (color: number, alpha: number) =>
    alpha < 8 ? 0 : 6 + color * TEXT_SHADES + Math.round((alpha * TEXT_SHADES) / 255) - 1;

  const pixels = new Uint8Array(row * height); // all page background (index 0)
  // x and baseline y in 1x units; `end` right-aligns at x, like text-anchor="end".
  const text = ({ x, y, text, end }: Text, size: number, color: number) => {
    const font = glyphs[size]!;
    const chars = [...text].map((char) => font[char]!);
    let pen = scale(x) - (end ? chars.reduce((sum, glyph) => sum + glyph.advance, 0) : 0);
    for (const glyph of chars) {
      const alpha = alphaOf(glyph.alpha);
      const x0 = Math.round(pen) + glyph.x, y0 = scale(y) + glyph.y;
      for (let i = 0; i < alpha.length; i++) {
        const at = (y0 + Math.floor(i / glyph.width)) * row + 1 + x0 + (i % glyph.width);
        // Glyphs may overlap slightly; keep the darker coverage.
        pixels[at] = Math.max(pixels[at]!, textIndex(color, alpha[i]!));
      }
      pen += glyph.advance;
    }
  };
  text({ x: left, y: PNG_PADDING + HEADING_BASELINE, text: heading(total, year) }, 16, 0);
  for (const label of graph.texts) text({ ...label, x: left + label.x, y: top + label.y }, 12, 1);

  // One row of a cell, inside its rounded corners, per y.
  const size = scale(CELL), radius = scale(RADIUS);
  const spans = Array.from({ length: size }, (_, y) => {
    const dy = Math.max(radius - y - 0.5, y + 0.5 - (size - radius), 0);
    const inset = dy === 0 ? 0 : Math.ceil(radius - 0.5 - Math.sqrt(radius * radius - dy * dy));
    return [inset, size - inset];
  });
  const cells = [...days.map((day) => ({ ...graph.position(day.date), level: day.level })), ...graph.legend];
  for (const { x, y, level } of cells) {
    const x0 = scale(left + x) + 1, y0 = scale(top + y);
    spans.forEach(([from, to], dy) => pixels.fill(1 + level, (y0 + dy) * row + x0 + from!, (y0 + dy) * row + x0 + to!));
  }

  const header = new Uint8Array(13);
  const view = new DataView(header.buffer);
  view.setUint32(0, width);
  view.setUint32(4, height);
  header.set([8, 3], 8); // 8-bit indexed color
  // "deflate" here is the zlib format PNG expects.
  const compressed = await new Response(
    new Blob([pixels]).stream().pipeThrough(new CompressionStream("deflate")),
  ).bytes();
  return new Blob([
    new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("PLTE", new Uint8Array(palette.flat())),
    chunk("IDAT", compressed),
    chunk("IEND", new Uint8Array()),
  ]).arrayBuffer();
}
