const cacheName = "ghgrass-shell-v2";
const historyPath = "/history";
const assets = ["/app.js", "/history.css", "/icon-192.png"];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(cacheName).then((cache) => cache.addAll([historyPath, ...assets])));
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
  if (origin !== self.location.origin || request.method !== "GET" || search) return;
  const home = request.mode === "navigate" && pathname === "/";
  if (!home && pathname !== historyPath && !assets.includes(pathname)) return;

  // Cache only the app shell. Graph and activity requests must keep their normal HTTP semantics.
  event.respondWith((async () => {
    try {
      const response = await fetch(request);
      if (!home && response.ok) {
        const copy = response.clone();
        await caches.open(cacheName).then((cache) => cache.put(request, copy)).catch(() => {});
      }
      return response;
    } catch (error) {
      const cached = await caches.match(home ? historyPath : request, { cacheName });
      if (cached) return cached;
      throw error;
    }
  })());
});
