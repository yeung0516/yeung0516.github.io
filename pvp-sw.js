const CACHE = "cloud-carnival-pvp-v8";
const ASSETS = [
  "./pvp.html",
  "./pvp/styles.css",
  "./pvp/app.js",
  "./pvp/rules.js",
  "./pvp/i18n.js",
  "./pvp/audio.js",
  "./pvp/nearby.js",
  "./pvp/sync.js",
  "./pvp/nearby-session.js",
  "./pvp/count21.js",
  "./pvp/vendor/qrcode.js",
  "./pvp/vendor/jsQR.js",
];

function isPvpAsset(url) {
  return url.pathname.endsWith("/pvp.html") || url.pathname.includes("/pvp/");
}

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key)))).then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== "GET" || !isPvpAsset(url)) return;
  event.respondWith(
    caches.match(event.request).then((cached) => {
      const fetched = fetch(event.request)
        .then((response) => {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(event.request, copy));
          return response;
        })
        .catch(() => cached);
      return cached || fetched;
    }),
  );
});
