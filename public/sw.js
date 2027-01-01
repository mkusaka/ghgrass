const cacheName = "ghgrass-shell-v3";
const pages = ["/", "/?theme=dark", "/history", "/history?theme=dark"];
const assets = ["/app.js", "/site.css", "/history.css", "/icon-192.png"];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(cacheName).then((cache) => cache.addAll([...pages, ...assets])));
});
self.addEventListener("activate", (event) => {
  event.waitUntil(Promise.all([
    self.clients.claim(),
    caches.keys().then((keys) => Promise.all(keys.filter((key) => key.startsWith("ghgrass-shell-") && key !== cacheName).map((key) => caches.delete(key)))),
  ]));
});
self.addEventListener("fetch", (event) => {
  const { request } = event;
  const { origin, pathname, search } = new URL(request.url);
  if (origin !== self.location.origin || request.method !== "GET") return;
  const path = pathname + search;
  const launch = request.mode === "navigate" && path === "/?launch=pwa";
  const page = request.mode === "navigate" && pages.includes(path);
  if (!launch && !page && !assets.includes(path)) return;

  // Cache only the app shell. Graph and activity requests must keep their normal HTTP semantics.
  event.respondWith((async () => {
    try {
      const response = await fetch(request);
      if (!launch && response.ok) {
        const copy = response.clone();
        await caches.open(cacheName).then((cache) => cache.put(request, copy)).catch(() => {});
      }
      return response;
    } catch (error) {
      // An offline launch shows the form rather than redirecting to a graph that needs a connection.
      const cached = await caches.match(launch ? "/" : request, { cacheName });
      if (cached) return cached;
      throw error;
    }
  })());
});
