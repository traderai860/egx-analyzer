// EGX Analyzer service worker: offline app shell. API data is always live (network only).
const CACHE = 'egx-shell-v132';
/* الصفحة نفسها مش بتتحفظ هنا: بتتحفظ من الشبكة مع كل فتحة (network-first)،
   عشان العامل الجديد ما ياخدش نسخة قديمة من كاش العامل القديم. */
const SHELL = [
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
  '/static/tvinds.js',
  '/static/tvmenu.js',
  '/static/levelset.js',
  '/static/rect.js',
  '/static/backup.js',
  '/static/extras.js',
  '/static/manifest.webmanifest',
  '/icons/icon-192.png',
  '/icons/icon-512.png'
];

/* Precache the shell with cache:'reload' so the HTTP cache can never hand the new worker
   an old copy of a file. skipWaiting takes over immediately. */
self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE)
      .then((c) => Promise.all(SHELL.map((u) => fetch(new Request(u + '?sw=' + CACHE, { cache: 'reload' }))
        .then((res) => (res && res.ok ? c.put(u, res) : null)).catch(() => null))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('message', (e) => {
  if (e.data === 'SKIP_WAITING') self.skipWaiting();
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
  // Page navigations: network first, so a new deploy's HTML is used as soon as it is online.
  // The cached copy is only a fallback for offline or a sleeping server.
  if (e.request.mode === 'navigate') {
    e.respondWith(
      fetch(e.request).then((res) => {
        if (res && res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put('/static/index.html', copy)); }
        return res;
      }).catch(() => caches.match('/static/index.html').then((hit) => hit || Response.error()))
    );
    return;
  }
  // Assets: stale-while-revalidate, but matched on the FULL url including ?v=, so a bumped
  // version is a cache miss and comes from the network. The fresh copy replaces it in the background.
  if (url.origin === location.origin) {
    e.respondWith(
      caches.match(e.request).then((hit) => {
        const upd = fetch(e.request).then((res) => {
          if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
          return res;
        }).catch(() => null);
        return hit || upd.then((res) => res || Response.error());
      })
    );
  }
});
