import { sitePath } from "./paths";
import { themes } from "./themes";
import type { Theme } from "./types";

export function renderSite({ page, theme, launch = false, invalid }: {
  page: "/" | "/history";
  theme: Theme;
  launch?: boolean;
  invalid?: string;
}) {
  const home = page === "/";
  const title = home ? "Open a graph" : "Viewed users";
  const otherTheme = theme === "dark" ? "light" : "dark";
  const themeLabel = otherTheme === "dark" ? "Dark" : "Light";
  return `<!doctype html>${(
    <html lang="en" data-theme={theme}>
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="theme-color" content={themes[theme].page} />
        <title>{title} · ghgrass</title>
        <link rel="manifest" href="/manifest.webmanifest" />
        <link rel="icon" href="/icon-192.png" />
        <link rel="apple-touch-icon" href="/icon-192.png" />
        <link rel="stylesheet" href="/site.css" />
        <link rel="stylesheet" href="/history.css" />
        <script type="module" src="/app.js"></script>
      </head>
      <body data-launch={launch ? "" : undefined}>
        <header class="topbar">
          <a class="brand" href={sitePath("/", theme)}>
            <img src="/icon-192.png" alt="" width="24" height="24" /> ghgrass
          </a>
          <nav class="topbar-actions" aria-label="App">
            <a class="button" href={sitePath(home ? "/history" : "/", theme)}>{home ? "Viewed users" : "Open a graph"}</a>
            <a class="button theme-toggle" href={sitePath(page, otherTheme)} aria-label={`Switch to ${otherTheme} theme`}>
              <span aria-hidden="true">{otherTheme === "dark" ? "☾" : "☀"}</span> {themeLabel}
            </a>
          </nav>
        </header>
        <main class="site-main">
          <h1 id="site-title" tabindex={home ? undefined : -1}>{title}</h1>
          {home ? (
            <>
              <p>Look up a GitHub contribution graph by username.</p>
              <form class="open-form" action="/">
                {theme === "dark" && <input type="hidden" name="theme" value={theme} />}
                <label for="username">GitHub username</label>
                <div class="search">
                  <div class="search-field">
                    <span aria-hidden="true">@</span>
                    <input id="username" name="username" placeholder="octocat" value={invalid} required maxlength={40} autocapitalize="none" autocomplete="off" spellcheck={false} aria-invalid={invalid !== undefined ? "true" : undefined} aria-describedby={invalid !== undefined ? "username-error" : undefined} />
                  </div>
                  <button class="button primary" type="submit">Open graph</button>
                </div>
                {invalid !== undefined && <p id="username-error" role="alert">Enter a valid GitHub username.</p>}
              </form>
            </>
          ) : (
            <>
              <p>Contribution graphs you’ve opened in this browser.</p>
              <div id="history-app"></div>
              <noscript><p>Enable JavaScript to see and manage your history on this device.</p></noscript>
            </>
          )}
        </main>
      </body>
    </html>
  )}`;
}
