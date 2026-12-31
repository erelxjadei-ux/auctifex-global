/* © 2026 AUCTIFEX. All rights reserved. */
// Keeps a copy of the app so it opens even with no signal.
// The network always wins when it is available, so updates still arrive right away.
const CACHE = "auctifex-v74";
const SHELL = ["./", "index.html", "style.css?v=40", "app.js?v=33", "fxmenu.js?v=2", "photoclips.js?v=12", "clips.js?v=29", "modes.js?v=2", "theme.js?v=3", "files.js?v=5", "assets/auctifex-logo.png", "assets/icon-192.png", "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2"];

self.addEventListener("install", event => {
  event.waitUntil(caches.open(CACHE).then(cache => Promise.allSettled(SHELL.map(url => cache.add(url)))));
  self.skipWaiting();
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys().then(keys => Promise.all(keys.filter(key => key !== CACHE).map(key => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  const ours = url.origin === self.location.origin;
  const library = url.hostname === "cdn.jsdelivr.net";
  if (!ours && !library) return; // never touch Supabase or payment traffic
  event.respondWith(
    fetch(request).then(response => {
      if (response && (response.ok || response.type === "opaque")) {
        const copy = response.clone();
        caches.open(CACHE).then(cache => cache.put(request, copy));
      }
      return response;
    }).catch(async () => {
      const cached = await caches.match(request, { ignoreSearch: false });
      if (cached) return cached;
      if (request.mode === "navigate") return (await caches.match("index.html")) || Response.error();
      return Response.error();
    })
  );
});
