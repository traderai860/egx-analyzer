// EGX Analyzer service worker: offline app shell. API data is always live (network only).
const CACHE = 'egx-shell-v157';
/* الصفحة نفسها مش بتتحفظ هنا: بتتحفظ من الشبكة مع كل فتحة (network-first)،
   عشان العامل الجديد ما ياخدش نسخة قديمة من كاش العامل القديم. */
const SHELL = [
  '/static/index.html',
  '/static/lwc.js',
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
  '/static/replay.js',
  '/static/backup.js',
  '/static/extras.js',
  '/static/manifest.webmanifest',
  '/icons/icon-192.png',
  '/icons/icon-512.png'
];

/* Precache the shell with cache:'reload' so the HTTP cache can never hand the new worker
   an old copy of a file. skipWaiting takes over immediately. */
/* The installed app window must never come up blank: if the cached shell is missing or empty
   (a first open with no network, or a cache cleared by an update), serve a small built-in page
   that retries by itself instead of an empty document. */
const RECOVERY = '<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8">'
  + '<meta name="viewport" content="width=device-width,initial-scale=1"><title>محلل البورصة المصرية</title>'
  + '<style>body{background:#131722;color:#d1d4dc;font:16px system-ui;display:flex;align-items:center;'
  + 'justify-content:center;height:100vh;margin:0;text-align:center}div{line-height:1.7}'
  + '.s{color:#787b86;font-size:13px;margin-top:8px}</style></head><body><div>'
  + '<div>جاري تحميل التطبيق…</div><div class="s">لو الشاشة فضلت كده، اقفل التطبيق وافتحه تاني</div></div>'
  + '<script>setTimeout(function(){location.reload()},4000)<\/script></body></html>';

async function shellOrRecovery() {
  try {
    const hit = await caches.match('/static/index.html');
    if (hit) {
      const txt = await hit.clone().text();
      if (txt && txt.length > 500 && txt.indexOf('<html') >= 0) return hit;
    }
  } catch (err) {}
  return new Response(RECOVERY, { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
}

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
  // Page navigations: network first, so a new deploy's HTML is used as soon as it is online.
  // The cached copy is only a fallback for offline or a sleeping server.
  if (e.request.mode === 'navigate') {
    e.respondWith((async () => {
      try {
        const res = await fetch(e.request);
        if (res && res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put('/static/index.html', copy)); return res; }
        // 502/503 while the server restarts or wakes: the installed app must still open, so serve the cached shell
        return await shellOrRecovery();
      } catch (err) {
        return await shellOrRecovery();
      }
    })());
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
