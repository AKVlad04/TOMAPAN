// Ține pe telefon doar fișierele aplicației. VERSION e pus în față de Worker (src/index.js) și se schimbă la fiecare publicare.
const CACHE = `tomapan-${VERSION}`;
const FILES = [
  "/", "/styles.css", "/manifest.webmanifest",
  "/app.js", "/art.js", "/net.js", "/pwa.js", "/react.js", "/reveal.js", "/social.js", "/stats.js", "/ui.js", "/shared/rules.js",
  "/fonts/archivo-latin-standard-normal.woff2", "/fonts/archivo-latin-ext-standard-normal.woff2",
  "/icons/favicon.svg", "/icons/favicon-48.png", "/icons/icon-192.png", "/icons/apple-touch-icon.png",
];

// Toate fișierele unei versiuni vin împreună; dacă unul lipsește, rămâne versiunea veche.
self.addEventListener("install", (e) => e.waitUntil(
  caches.open(CACHE).then((cache) => cache.addAll(FILES.map((url) => new Request(url, { cache: "reload" })))),
));

self.addEventListener("activate", (e) => e.waitUntil((async () => {
  for (const key of await caches.keys()) if (key !== CACHE) await caches.delete(key);
  await self.clients.claim();
})()));

// Versiunea nouă preia aplicația doar când pagina spune că nu se joacă (pwa.js).
self.addEventListener("message", (e) => { if (e.data === "update") self.skipWaiting(); });

// Ce nu e în listă (API, conturi, camere, QR) trece direct la rețea și nu se salvează niciodată.
self.addEventListener("fetch", (e) => {
  const { origin, pathname } = new URL(e.request.url);
  if (e.request.method !== "GET" || origin !== location.origin || !FILES.includes(pathname)) return;
  e.respondWith(caches.open(CACHE).then((cache) => cache.match(pathname)).then((hit) => hit ?? fetch(e.request)));
});
