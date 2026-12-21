// Önce ağ, olmazsa önbellek: güncelleme hemen gelir, bağlantı yokken bota karşı oynanır.
const CACHE = 'yanki-2';
const FILES = [
  './',
  'index.html',
  'manifest.webmanifest',
  'css/style.css',
  'js/audio.js',
  'js/bot.js',
  'js/config.js',
  'js/main.js',
  'js/maps.js',
  'js/match.js',
  'js/net.js',
  'js/planner.js',
  'js/render.js',
  'js/sim.js',
  'fonts/dela-latin-ext.woff2',
  'fonts/dela-latin.woff2',
  'fonts/familjen-latin-ext.woff2',
  'fonts/familjen-latin.woff2',
  'img/ikon.svg',
  'img/ikon-180.png',
];
self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)));
});
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const res = await fetch(e.request);
      if (res.ok) cache.put(e.request, res.clone());
      return res;
    } catch {
      return (await cache.match(e.request, { ignoreSearch: true })) ?? Response.error();
    }
  })());
});
