// Service Worker: macht die App offline nutzbar.
// Bei Änderungen an den App-Dateien VERSION hochzählen, damit Handys das Update laden.
// Achtung: gleiche Domain wie die Notizen-App -> nur Caches mit eigenem Präfix anfassen.
const PREFIX = 'zwei-dinge-';
const VERSION = PREFIX + 'v1';
const FILES = [
  './',
  './index.html',
  './app.css',
  './app.js',
  './manifest.webmanifest',
  './icons/icon.svg',
  './icons/icon-180.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
];

const fill = () => caches.open(VERSION).then((c) => c.addAll(FILES));

self.addEventListener('install', (e) => {
  e.waitUntil(fill().then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith(PREFIX) && k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Die App meldet sich beim Start: Cache auffüllen, falls eine andere App ihn gelöscht hat.
self.addEventListener('message', (e) => {
  if (e.data === 'cache') e.waitUntil(caches.has(VERSION).then((ok) => ok || fill()));
});

// Erst Netz (für Updates), bei fehlendem Netz aus dem Speicher
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  if (url.origin !== self.location.origin || !url.pathname.startsWith(new URL(self.registration.scope).pathname)) return;
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(VERSION).then((c) => c.put(e.request, copy));
        }
        return res;
      })
      .catch(() => caches.match(e.request, { ignoreSearch: true }))
  );
});
