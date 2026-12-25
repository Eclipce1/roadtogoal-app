// Keeps the app opening with no connection. Network first, so a new version
// always wins when there is a connection; the cache is only the fallback.
const CACHE = "roadtogoal-shell-v18";
const SHELL = [
  "./",
  "./index.html",
  "./canvas.js","./canvas-model.js","./canvas.css",
  "./style.css", "./planning.js", "./planner.js", "./planner.css",
  "./manifest.webmanifest","./start.webmanifest",
  "./icons/apple-touch-icon.png",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/icon-maskable-512.png",
  "./dayclock.js",
  "./quotes.js",
  "./sound.js",
  "./icons.js",
  "./app.js",
  "./goalplan.js",
  "./ledger.js","./finance.js","./finance.css",
  "./habit.js","./habit-stats.js","./habit-guide.js","./habits.js","./habits.css",
  "./stepcard.js",
  "./graph.js",
  "./goals.js",
  "./agenda.js",
  "./study.js",
  "./day.js",
  "./auth.js",
  "./config.js",
  "./sync.js",
];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("roadtogoal-shell-") && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET" || new URL(req.url).origin !== self.location.origin) return;
  const url = new URL(req.url);
  if (!url.href.startsWith(self.registration.scope)) return;
  const local = "./" + url.pathname.slice(new URL(self.registration.scope).pathname.length);
  if (!SHELL.includes(local) || url.searchParams.has('preview')) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const response = await fetch(req, { cache: "no-cache" });
      if (response.ok) {
        try { await cache.put(local, response.clone()); } catch {}
        return response;
      }
      return (await cache.match(local)) || response;
    } catch {
      return (await cache.match(local)) || Response.error();
    }
  })());
});
