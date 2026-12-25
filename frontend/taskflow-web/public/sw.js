// Only the standalone capture page and its public assets are available offline.
// Increment this version when changing the page or its dependencies.
const cachePrefix = 'taskflow-offline-';
const cacheName = cachePrefix + 'v3';
const assets = [
  '/offline.html',
  '/offline.js',
  '/drafts.js',
  '/manifest.webmanifest',
  '/icons/taskflow-192.png',
  '/icons/taskflow-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(cacheName).then((cache) => cache.addAll(assets)));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) {
        if (key.startsWith(cachePrefix) && key !== cacheName) await caches.delete(key);
      }
      await self.clients.claim();
    })(),
  );
});

async function offline(path) {
  const cache = await caches.open(cacheName);
  return (await cache.match(path)) ?? Response.error();
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (assets.includes(url.pathname)) {
    event.respondWith(offline(url.pathname));
    return;
  }
  if (request.mode !== 'navigate' || /^\/(api|actuator|v3|swagger-ui)(\/|$)/.test(url.pathname))
    return;
  event.respondWith(fetch(request).catch(() => offline('/offline.html')));
});
