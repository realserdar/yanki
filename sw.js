// Önce ağ, olmazsa önbellek: güncelleme hemen gelir, bağlantı yokken bota karşı oynanır.
const CACHE = 'yanki-3';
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
  'ses/balon.mp3',
  'ses/darbe.mp3',
  'ses/dokun.mp3',
  'ses/gecis.mp3',
  'ses/geldi.mp3',
  'ses/hata.mp3',
  'ses/hazir.mp3',
  'ses/kirmizi-ah-1.mp3',
  'ses/kirmizi-ah-2.mp3',
  'ses/kirmizi-ah-3.mp3',
  'ses/kirmizi-ciglik.mp3',
  'ses/kirmizi-gul.mp3',
  'ses/koro-1.mp3',
  'ses/koro-2.mp3',
  'ses/koro-3.mp3',
  'ses/mac-esit.mp3',
  'ses/mac-iyi.mp3',
  'ses/mac-kotu.mp3',
  'ses/mavi-ah-1.mp3',
  'ses/mavi-ah-2.mp3',
  'ses/mavi-ah-3.mp3',
  'ses/mavi-ciglik.mp3',
  'ses/mavi-gul.mp3',
  'ses/nara.mp3',
  'ses/sec.mp3',
  'ses/sek.mp3',
  'ses/tik.mp3',
  'ses/tur-esit.mp3',
  'ses/tur-iyi.mp3',
  'ses/tur-kotu.mp3',
  'ses/yumruk.mp3',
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
