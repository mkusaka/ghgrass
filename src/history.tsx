export function renderHistory(launch: boolean, username = "", invalid = false) {
  return `<!doctype html>${(
    <html lang="en">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="theme-color" content="#ffffff" />
        <title>Viewed users · ghgrass</title>
        <link rel="manifest" href="/manifest.webmanifest" />
        <link rel="icon" href="/icon-192.png" />
        <link rel="apple-touch-icon" href="/icon-192.png" />
        <link rel="stylesheet" href="/history.css" />
        <script type="module" src="/app.js"></script>
      </head>
      <body>
        <main>
          <header>
            <span class="brand"><img src="/icon-192.png" alt="" width="28" height="28" /> ghgrass</span>
            <h1>Viewed users</h1>
            <p>Pick up where you left off, or open a GitHub contribution graph.</p>
          </header>
          <form action="/">
            <label for="username">GitHub username</label>
            <div class="search">
              <input id="username" name="username" placeholder="e.g. octocat" value={username} required maxlength={39} autocapitalize="none" autocomplete="off" spellcheck={false} aria-invalid={invalid ? "true" : undefined} />
              <button type="submit">Open graph</button>
            </div>
            {invalid && <p role="alert">Enter a valid GitHub username.</p>}
          </form>
          <section aria-labelledby="recent">
            <h2 id="recent">Recently viewed</h2>
            <div id="history-app" data-launch={launch ? "" : undefined}></div>
            <noscript><p>Enable JavaScript to see and manage your history on this device.</p></noscript>
          </section>
          <footer>History stays in this browser. Pin one user to open their graph on launch.</footer>
        </main>
      </body>
    </html>
  )}`;
}
