const CACHE_NAME = "raktdaan-goa-v3";
const APP_SHELL = [
  "./",
  "./index.html",
  "./verify.html",
  "./style.css",
  "./app.js?v=3",
  "./verify.js?v=3",
  "./manifest.json",
  "./icon.svg",
  "./js/config.js?v=3",
  "./js/cooldown.js?v=3",
  "./js/db.js?v=3",
  "./js/qr.js?v=3"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL)).catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Network-First with Cache Fallback (always serves latest code online, works offline in hospital basements)
self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    fetch(event.request)
      .then((response) => {
        if (response && response.status === 200) {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
        }
        return response;
      })
      .catch(() => caches.match(event.request))
  );
});
