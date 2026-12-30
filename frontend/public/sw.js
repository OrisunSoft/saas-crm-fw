self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', (event) => {
  // Network-first pass-through so Chrome/Android/Edge treat the app as an installable PWA
  if (event.request.method !== 'GET') return;
  event.respondWith(fetch(event.request));
});
