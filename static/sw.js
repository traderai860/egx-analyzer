// EGX Analyzer service worker: offline app shell. API data is always live (network only).
const CACHE = 'egx-shell-v78';
const SHELL = [
  '/',
  '/static/index.html',
  '/static/gann.js',
  '/static/planetlevels.js',
  '/static/fvg.js',
  '/static/aspects.js',
  '/static/chat.js',
  '/static/pump.js',
  '/static/tools.js',
  '/static/layers.js',
  '/static/botdeals.js',
  '/static/screener.js',
  '/static/investors.js',
  '/static/indset.js',
  '/static/backup.js',
  '/static/extras.js',
  '/static/manifest.webmanifest',
  '/icons/icon-192.png',
  '/icons/icon-512.png'
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  // Live data must never come from cache.
  if (url.origin === location.origin && url.pathname.startsWith('/api/')) return;
  // CDN library: cache first (only changes when the HTML bumps its URL).
  if (url.hostname === 'unpkg.com') {
    e.respondWith(
      caches.match(e.request).then((hit) => hit || fetch(e.request).then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
        return res;
      }))
    );
    return;
  }
  // App shell: stale-while-revalidate. Cached copy paints instantly (the server
  // may be waking from sleep); the fresh copy replaces it in the background and
  // the controllerchange reload in index.html applies the update.
  if (url.origin === location.origin) {
    e.respondWith(
      caches.match(e.request, { ignoreSearch: true }).then((hit) => {
        const upd = fetch(e.request).then((res) => {
          if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
          return res;
        }).catch(() => null);
        return hit || upd.then((res) => res || Response.error());
      })
    );
  }
});
