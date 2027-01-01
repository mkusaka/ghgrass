import { BrandMark } from "./header";
import { Icon } from "./icons";
import { homePath } from "./paths";
import { themes } from "./themes";
import type { Theme } from "./types";

export function renderHome({ theme, launch = false, invalid }: {
  theme: Theme;
  launch?: boolean;
  invalid?: string;
}) {
  const otherTheme = theme === "dark" ? "light" : "dark";
  const themeLabel = otherTheme === "dark" ? "Dark" : "Light";
  return `<!doctype html>${(
    <html lang="en" data-theme={theme}>
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="theme-color" content={themes[theme].page} />
        <title>Open a graph · ghgrass</title>
        <link rel="manifest" href="/manifest.webmanifest" />
        <link rel="icon" href="/icon-192.png" />
        <link rel="apple-touch-icon" href="/icon-192.png" />
        <link rel="stylesheet" href="/site.css" />
        <link rel="stylesheet" href="/history.css" />
        <script type="module" src="/app.js"></script>
      </head>
      <body data-launch={launch ? "" : undefined}>
        <header class="topbar">
          <a class="brand" href={homePath(theme)}>
            <BrandMark /> ghgrass
          </a>
          <a class="button theme-toggle" href={homePath(otherTheme)} aria-label={`Switch to ${otherTheme} theme`}>
            <Icon name={otherTheme === "dark" ? "moon" : "sun"} /> {themeLabel}
          </a>
        </header>
        <main class="site-main">
          <h1>Open a graph</h1>
          <p>Look up a GitHub contribution graph by username.</p>
          <form class="open-form" action="/">
            {theme === "dark" && <input type="hidden" name="theme" value={theme} />}
            <label for="username">GitHub username</label>
            <div class="search">
              <div class="search-field">
                <span aria-hidden="true">@</span>
                <input id="username" name="username" placeholder="octocat" value={invalid} required maxlength={40} autocapitalize="none" autocomplete="off" spellcheck={false} aria-invalid={invalid !== undefined ? "true" : undefined} aria-describedby={invalid !== undefined ? "username-error" : undefined} />
              </div>
              <button class="button primary" type="submit"><Icon name="search" /> Open graph</button>
            </div>
            {invalid !== undefined && <p id="username-error" role="alert">Enter a valid GitHub username.</p>}
          </form>
          <section class="history-section" aria-labelledby="viewed-users">
            <h2 id="viewed-users" tabindex={-1}>Viewed users</h2>
            <div id="history-app"></div>
            <noscript><p>Enable JavaScript to see and manage your history on this device.</p></noscript>
          </section>
        </main>
      </body>
    </html>
  )}`;
}
