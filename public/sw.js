const CACHE_NAME = 'ffd-hub-v15';
const APP_SHELL = [
  './',
  './index.html',
  './css/styles.css',
  './js/app.js',
  './js/archive.js',
  './js/community-playlists.js',
  './js/config.js',
  './js/storage.js',
  './js/likes.js',
  './js/player.js',
  './js/globe.js',
  './js/playlists.js',
  './js/trivia.js',
  './js/five-clues.js',
  './js/multiplayer.js',
  './js/qr.js',
  './js/two-truths.js',
  './js/tips.js',
  './js/suggest.js',
  './js/share.js',
  './manifest.webmanifest',
  './icons/logo-192.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL)).catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // Skip external audio streams & API calls
  if (url.origin !== location.origin || url.pathname.startsWith('/api/')) return;

  event.respondWith(
    fetch(new Request(req, { cache: 'no-cache' }))
      .then((res) => {
        if (res && res.ok) {
          const clone = res.clone();
          caches.open(CACHE_NAME).then((c) => c.put(req, clone)).catch(() => {});
        }
        return res;
      })
      .catch(() => caches.match(req))
  );
});
