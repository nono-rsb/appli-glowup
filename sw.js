/* Mogup — service worker (cache offline + notifications push) */
const CACHE = "mogup-v29";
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

/* ---- Notifications push ---- */
const PUSH_LINES = [
  "C'est l'heure de ton glow-up ! N'oublie pas tes tâches du jour 💪",
  "Ta flamme t'attend 🔥 Coche tes tâches avant de dormir !",
  "2 minutes de skincare = une meilleure peau. On y va ? ✨",
  "Un jour coché à la fois. Garde ta série 🔥",
  "Ton futur toi te remercie. C'est le moment de t'en occuper 💜",
];
self.addEventListener("push", (e) => {
  let title = "Mogup 🔥";
  let body = PUSH_LINES[Math.floor(Math.random() * PUSH_LINES.length)];
  try { if (e.data) { const d = e.data.json(); if (d.title) title = d.title; if (d.body) body = d.body; } } catch (_) {}
  e.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: "./icon-192.png",
      badge: "./icon-192.png",
      tag: "mogup-reminder",
      renotify: true,
      vibrate: [80, 40, 80],
      data: { url: "./" },
    })
  );
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  e.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((cl) => {
      for (const c of cl) { if ("focus" in c) return c.focus(); }
      if (self.clients.openWindow) return self.clients.openWindow("./");
    })
  );
});
