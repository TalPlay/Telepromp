// Service Worker: App offline verfügbar halten, Modelle aus dem Cache liefern.

const APP_CACHE = 'telepromp-app-v1';
const MODEL_CACHE = 'telepromp-models-v1';

const APP_SHELL = [
  './',
  'index.html',
  'css/app.css',
  'manifest.webmanifest',
  'vendor/vosk/vosk.js',
  'js/main.js',
  'js/parser.js',
  'js/matcher.js',
  'js/reminders.js',
  'js/normalize.js',
  'js/prompter.js',
  'js/storage.js',
  'js/models.js',
  'js/asr.js',
  'js/demo.js',
  'js/audio-worklet.js',
  'assets/icon.svg',
  'assets/icon-192.png',
  'assets/icon-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(APP_CACHE);
    await Promise.all(APP_SHELL.map((url) => cache.add(url).catch(() => {})));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.map((n) => (n !== APP_CACHE && n !== MODEL_CACHE) ? caches.delete(n) : null));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Sprachmodelle: immer zuerst aus dem Cache, sie ändern sich nie.
  if (url.pathname.includes('/models/')) {
    event.respondWith((async () => {
      const cache = await caches.open(MODEL_CACHE);
      const hit = await cache.match(stripQuery(url));
      if (hit) return hit;
      const response = await fetch(request);
      if (response.ok) cache.put(stripQuery(url), response.clone());
      return response;
    })());
    return;
  }

  // App-Dateien: Cache zuerst, im Hintergrund auffrischen.
  event.respondWith((async () => {
    const cache = await caches.open(APP_CACHE);
    const hit = await cache.match(request, { ignoreSearch: true });
    const network = fetch(request).then((response) => {
      if (response && response.ok) cache.put(request, response.clone());
      return response;
    }).catch(() => null);
    return hit || (await network) || new Response('Offline', { status: 503 });
  })());
});

function stripQuery(url) {
  return url.origin + url.pathname;
}
