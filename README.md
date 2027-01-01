# ghgrass

GitHub contribution graphs, without the extras.

A Cloudflare Worker that renders a user's public contribution graph as an SVG
that looks like the one on their GitHub profile, for embedding in READMEs.

## Usage

```md
![contributions](https://<your-worker>/api/<username>.svg)
![contributions](https://<your-worker>/api/<username>.svg?theme=dark)
```

| Parameter | Values          | Default |
| --------- | --------------- | ------- |
| `theme`   | `light`, `dark` | `light` |
| `year`    | e.g. `2025`     | the last year |

Opening the SVG directly shows per-day tooltips; images embedded in a README are static.
`/api/<username>` (same parameters) serves a page sized for phones that
embeds the SVG under a "N contributions in the last year" heading and scrolls sideways
to the latest week, like the graph on GitHub. A link at the top right switches the theme,
the years with contributions are listed as on GitHub, and buttons copy the SVG and PNG URLs.
It shares the SVG's cache and never calls GitHub itself. The profile menu has
**Reload**, which reloads the page using normal server caching, and **Hard reload graph**,
which asks GitHub for a fresh graph for the selected year without refreshing activity.
Below the graph it loads the public activity of the latest month (of the selected year) from
`/api/<username>/activity.json?month=YYYY-MM` and renders it with `hono/jsx/dom`.
The initial activity request runs independently of the graph; only the activity panel shows a
loading state. "Show more activity" adds the month before.
`/api/<username>.png` renders the page (heading and graph) as a PNG, used as its `og:image`
for link previews (Slack, X, ...), which can't show SVG. `scripts/glyphs.py` regenerates
its prerendered text glyphs in `src/glyphs.ts`.

URLs are normalized for caching: an uppercase username, `theme=light`, unknown query
parameters or `year` before `theme` get a `301` redirect to the canonical URL.

| Status    | Meaning                                       |
| --------- | --------------------------------------------- |
| 200       | SVG, PNG, or HTML without an extension        |
| 301       | Redirect to the canonical URL                 |
| 400       | Invalid username or parameter                 |
| 404       | GitHub user not found                         |
| 429       | Rate limited by this service (per username)   |
| 502 / 503 | GitHub API failure or rate limit              |

Error responses are never cached.

When GitHub fails on the whole year and the graph has to be fetched in pieces, the SVG
is streamed: cells appear as their chunks arrive, and a trailing `<style>` corrects their
levels once the year is complete. Such a response is `no-store` and, if a later fetch fails,
ends without `</svg>`; later requests are served from the cached calendar (see below). Viewers that buffer (`<img>`, READMEs through Camo) show it only when complete. The PNG cannot be drawn incrementally, so it is sent once whole.

### Install and revisit users

Open `/` and install ghgrass from your browser (on iOS, use **Add to Home Screen**).
Use **Viewed users** on a graph page to go directly to `/history`, where you can open
another GitHub username or revisit a recent graph. The card’s **⋯** menu lets you pin,
unpin, or remove that user. At most one user is pinned; opening the app at `/` opens
that user's last-viewed graph. Removing the pinned card also clears the pin.

History and the pin are stored only in this browser’s IndexedDB. After the service worker
installs, the history list is available offline; graphs and activity still need a connection.

### Example

<a href="https://ghgrass.polyfill.workers.dev/api/mkusaka">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://ghgrass.polyfill.workers.dev/api/mkusaka.svg?theme=dark">
    <img alt="mkusaka's contribution graph" src="https://ghgrass.polyfill.workers.dev/api/mkusaka.svg">
  </picture>
</a>

`<picture>` follows the viewer's GitHub theme. Images in a README are static, so
the link opens the HTML page, where hovering or tapping a day shows its count:

```html
<a href="https://ghgrass.polyfill.workers.dev/api/mkusaka">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://ghgrass.polyfill.workers.dev/api/mkusaka.svg?theme=dark">
    <img alt="mkusaka's contribution graph" src="https://ghgrass.polyfill.workers.dev/api/mkusaka.svg">
  </picture>
</a>
```

## How it works

- The calendar is fetched from GitHub's GraphQL API (`contributionCalendar`)
  for the 53 Sunday-based weeks ending today (UTC), using a GitHub App
  installation token that is cached until shortly before it expires.
- GitHub fails (502/504, timeouts or "Something went wrong") on ranges with many
  contributions. The whole range is tried first (up to 3 times, as it often succeeds on a retry) so GitHub's own
  levels and counts are used; split ranges report higher counts than the profile page.
  On failure it is fetched in 4-week chunks, failing chunks in weeks and failing
  weeks in days (at most 100 requests). Because GitHub computes levels relative to the
  requested range, levels are then recomputed over the whole year with GitHub's
  undocumented rule as reverse-engineered by
  [akerl/githubstats](https://github.com/akerl/githubstats): quarters of the
  largest daily count after ignoring the first few outliers in date order. It
  matched every level of 206 sampled ranges.
- Responses are cached by Workers Cache (`cache.enabled`) for 10 minutes and
  served stale for up to an hour while revalidating:
  `Cloudflare-CDN-Cache-Control: public, max-age=600, stale-while-revalidate=3600`,
  `Cache-Control: public, max-age=0`.
- The fetched calendar is cached separately per username and year (the `Calendars` entrypoint in
  `src/worker.ts`, also behind Workers Cache), so both themes, the SVG and the PNG share one
  fetch in every data center. It lasts 10 minutes; if the range had to be split, it is then
  served for up to a day while being refreshed in the background. `X-Generated` on an image is
  the time its calendar was fetched.
- An image request with `Cache-Control: no-cache` (including **Hard reload graph**) purges
  that calendar, fetches it from GitHub again and purges its cached images. Workers Cache ignores that request header, so an
  uncached entrypoint runs in front of the cached ones. A hard reload counts twice towards the
  rate limit; beyond it, or when GitHub fails, the cached graph is served.
- Activity is fetched a month at a time, or by weeks (failing weeks by days) and added up when GitHub
  fails on the month. Private repositories are only counted, never named. It has a rate limit
  of its own per username, and is cached like the images; a hard reload does not refresh it.
- Colors come from `@primer/primitives` 11.10.0.

## GitHub App

The Worker authenticates as a GitHub App installation. The App needs no
permissions: public contribution data is readable by any installation.

1. Open <https://github.com/settings/apps/new> (or your organization's
   Settings → Developer settings → GitHub Apps → New GitHub App).
2. Fill in:
   - **GitHub App name**: anything unique, e.g. `ghgrass-<your-name>`.
   - **Homepage URL**: your Worker URL.
   - **Webhook**: uncheck **Active**.
   - **Permissions**: leave everything at **No access**.
   - **Where can this GitHub App be installed?**: **Only on this account**.
3. Click **Create GitHub App** and note the **Client ID** (`Iv23li...`).
4. Under **Credentials** → **Key pairs** (not Client secrets), click **New key**;
   a `.pem` file downloads.
5. Click **Install App** in the sidebar and install it on your account
   (if asked for repositories, any single one will do). The Worker finds the
   installation itself, so the App must have exactly one installation.
6. Convert the key to PKCS#8, which WebCrypto requires, store both secrets and
   delete the local key files:

   ```sh
   openssl pkcs8 -topk8 -nocrypt -in <app>.private-key.pem -out app.pkcs8.pem
   pnpm wrangler secret put GITHUB_APP_CLIENT_ID
   pnpm wrangler secret put GITHUB_APP_PRIVATE_KEY < app.pkcs8.pem
   rm <app>.private-key.pem app.pkcs8.pem
   ```

## Development

```sh
pnpm install
cp .dev.vars.example .dev.vars   # set the GitHub App credentials
pnpm dev
pnpm test
pnpm typecheck
```

Wrangler builds the browser TSX in `src/client/` into `public/app.js` for dev and deploy.
Run `pnpm build:client` to build only that bundle.

## Deploy

1. Set a unique `namespace_id` for the rate limiter in `wrangler.jsonc`.
2. Create the GitHub App and store its secrets (see above).
3. `pnpm deploy`
