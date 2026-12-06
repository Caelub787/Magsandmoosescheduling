// The server fills in VERSION and ASSETS each deploy, so installed apps update on their own.
const VERSION = '__VERSION__';
const ASSETS = "__ASSETS__";
const SHELL = `shell-${VERSION}`;
const DATA = 'data-v1';
const FONTS = 'fonts-v1';

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(SHELL)
      .then((cache) => cache.addAll(ASSETS.map((url) => new Request(url, { cache: 'reload' }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('shell-') && k !== SHELL).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  if (event.data === 'clear-data') caches.delete(DATA);
});

const offlineJson = () => new Response(JSON.stringify({ error: 'You’re offline right now. Try again when you’re connected.' }), {
  status: 503, headers: { 'content-type': 'application/json' },
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // Fonts: use the saved copy, refresh in the background.
  if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
    event.respondWith(caches.open(FONTS).then(async (cache) => {
      const hit = await cache.match(req);
      const net = fetch(req).then((res) => { if (res.ok || res.type === 'opaque') cache.put(req, res.clone()); return res; }).catch(() => hit);
      return hit || net;
    }));
    return;
  }
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/cal/') || url.pathname.startsWith('/api/live') || url.pathname === '/sw.js' || url.pathname === '/healthz') return;

  // Data: always try the network first, fall back to the last copy so schedules work offline.
  if (url.pathname.startsWith('/api/')) {
    event.respondWith(
      fetch(req).then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(DATA).then((c) => c.put(req, copy)); }
        return res;
      }).catch(async () => (await caches.match(req, { cacheName: DATA })) || offlineJson())
    );
    return;
  }

  // Pages: network first, then the saved app shell.
  if (req.mode === 'navigate') {
    event.respondWith(fetch(req).catch(async () => (await caches.match('/', { cacheName: SHELL })) || Response.error()));
    return;
  }

  // App files: saved copy first (they're versioned by deploy).
  event.respondWith(
    caches.match(req, { cacheName: SHELL }).then((hit) => hit || fetch(req).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(SHELL).then((c) => c.put(req, copy)); }
      return res;
    }))
  );
});
