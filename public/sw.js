// Ține pe telefon doar fișierele aplicației. VERSION e pus în față de Worker (src/index.js) și se schimbă la fiecare publicare.
const CACHE = `tomapan-${VERSION}`;
const FILES = [
  "/", "/styles.css", "/arcade.css", "/knockout.css", "/m10.css", "/m11.css", "/party.css", "/manifest.webmanifest",
  "/app.js", "/arcade.js", "/art.js", "/flat.js", "/guy3d.js", "/net.js", "/party.js", "/pwa.js", "/reveal.js", "/social.js", "/stats.js", "/ui.js",
  "/games/rounds.js", "/games/classic.js", "/games/fulger.js", "/games/unic.js", "/games/maraton.js", "/games/ballot.js", "/games/knockout.js", "/games/bomba.js", "/games/supravietuire.js", "/games/ultimul.js", "/games/telepatie.js", "/games/lant.js", "/games/licitatie.js", "/games/alfabet.js", "/games/ghiceste.js",
   "/shared/games.js", "/shared/rules.js", "/shared/categories.js", "/shared/knockout.js", "/shared/party.js", "/img/char/all.webp",
  "/fonts/archivo-latin-standard-normal.woff2", "/fonts/archivo-latin-ext-standard-normal.woff2",
  "/icons/favicon.svg", "/icons/favicon-48.png", "/icons/icon-192.png", "/icons/apple-touch-icon.png",
];

// Randările vin doar când apar pe ecran și rămân între versiuni: o imagine schimbată primește un nume nou.
const IMAGES = "tomapan-img";

// Toate fișierele unei versiuni vin împreună; dacă unul lipsește, rămâne versiunea veche.
self.addEventListener("install", (e) => e.waitUntil(
  caches.open(CACHE).then((cache) => cache.addAll(FILES.map((url) => new Request(url, { cache: "reload" })))),
));

self.addEventListener("activate", (e) => e.waitUntil((async () => {
  for (const key of await caches.keys()) if (key !== CACHE && key !== IMAGES) await caches.delete(key);
  await self.clients.claim();
})()));

// Versiunea nouă preia aplicația doar când pagina spune că nu se joacă (pwa.js).
self.addEventListener("message", (e) => { if (e.data === "update") self.skipWaiting(); });

// Ce nu e în listă (API, conturi, camere, QR) trece direct la rețea și nu se salvează niciodată.
self.addEventListener("fetch", (e) => {
  const { origin, pathname } = new URL(e.request.url);
  if (e.request.method !== "GET" || origin !== location.origin) return;
  if (pathname.startsWith("/img/") && !FILES.includes(pathname)) return e.respondWith(image(e.request));
  if (!FILES.includes(pathname)) return;
  e.respondWith(caches.open(CACHE).then((cache) => cache.match(pathname)).then((hit) => hit ?? fetch(e.request)));
});

async function image(request) {
  const cache = await caches.open(IMAGES), hit = await cache.match(request.url);
  if (hit) return hit;
  const res = await fetch(request);
  if (res.ok) await cache.put(request.url, res.clone()).catch(() => { /* fără loc pe telefon: imaginea se vede oricum */ });
  return res;
}
