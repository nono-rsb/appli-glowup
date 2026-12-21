/* Mogup — service worker (cache offline) */
const CACHE = "mogup-v16";
const ASSETS = [
  "./",
  "./index.html",
  "./styles.css",
  "./app.js",
  "./manifest.webmanifest",
  "./icon.svg",
  "./icon-192.png",
  "./icon-512.png",
  "./apple-touch-icon.png",
];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

/* Network-first pour les assets de l'app (évite les versions périmées),
   cache en secours hors-ligne. Les requêtes externes (API Gemini) passent direct. */
self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET") return;
  try { if (new URL(e.request.url).origin !== self.location.origin) return; } catch (_) { return; }
  e.respondWith(
    fetch(e.request).then((res) => {
      const copy = res.clone();
      caches.open(CACHE).then((c) => c.put(e.request, copy)).catch(() => {});
      return res;
    }).catch(() => caches.match(e.request).then((c) => c || caches.match("./index.html")))
  );
});
