/* Offline support: app shell is precached; recordings and images are cached on first use. */
const SHELL = "kp-shell-v1";
const MEDIA = "kp-media";
const SHELL_FILES = [
  "./", "index.html", "style.css", "app.js", "manifest.webmanifest",
  "data/hangul.json", "data/vocab.json", "icons/icon-180.png", "icons/icon-192.png", "icons/icon-512.png",
];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(SHELL_FILES)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("kp-shell-") && k !== SHELL).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== location.origin) return;

  if (/\/(audio|img)\//.test(url.pathname)) {
    // media never changes: cache first
    e.respondWith(
      caches.match(req, { ignoreSearch: true }).then((hit) => hit || fetch(req).then((res) => {
        if (res.ok && res.status === 200) { const copy = res.clone(); caches.open(MEDIA).then((c) => c.put(req, copy)); }
        return res;
      })),
    );
    return;
  }

  // app shell & data: network first so updates arrive, cache when offline
  e.respondWith(
    fetch(req).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(SHELL).then((c) => c.put(req, copy)); }
      return res;
    }).catch(() => caches.match(req, { ignoreSearch: true }).then((hit) => hit || caches.match("index.html"))),
  );
});
