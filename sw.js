// Service worker for ألعاب الحركة.
//
// The shell is precached so the app opens with no network, and the page itself
// is always fetched from the network first, so a new build shows up on the next
// open instead of being served from an old cache. Bump VERSION whenever the
// shell files change: the install step then drops the old cache, skipWaiting
// puts the new worker in charge straight away, and the page reloads once.
const VERSION = 'hm-2026-12-12-1';
const SHELL_CACHE = 'hm-shell-' + VERSION;
const RUNTIME_CACHE = 'hm-runtime-' + VERSION;

const SHELL = [
  './',
  './index.html',
  './styles.css',
  './core.js',
  './pose.js',
  './main.js',
  './manifest.webmanifest',
  './icon.svg',
  './icon-192.png',
  './icon-512.png',
  './icon-maskable-512.png',
  './apple-touch-icon.png',
  './games/fruit.js',
  './games/balloons.js',
  './games/jump.js',
  './games/dog.js',
  './games/count.js',
  './games/mirror.js',
  './games/letters.js',
  './games/star.js',
  './games/draw.js',
  './games/dance.js',
  './games/duel.js'
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL_CACHE);
    // one failed file must not block the install
    await Promise.all(SHELL.map((url) => cache.add(new Request(url, { cache: 'reload' })).catch(() => {})));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keep = [SHELL_CACHE, RUNTIME_CACHE];
    const names = await caches.keys();
    await Promise.all(names.filter((n) => keep.indexOf(n) < 0).map((n) => caches.delete(n)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // The page: network first, so an update is picked up as soon as there is a
  // connection; the cached copy is only the offline fallback.
  if (req.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        const fresh = await fetch(req);
        const cache = await caches.open(SHELL_CACHE);
        cache.put('./index.html', fresh.clone()).catch(() => {});
        return fresh;
      } catch (e) {
        const cache = await caches.open(SHELL_CACHE);
        return (await cache.match('./index.html')) || (await cache.match('./')) || Response.error();
      }
    })());
    return;
  }

  // The pose and hand models come from a CDN. Cache them on first use so the
  // games keep working offline after one online round.
  if (url.origin !== self.location.origin) {
    event.respondWith((async () => {
      const cache = await caches.open(RUNTIME_CACHE);
      const hit = await cache.match(req);
      if (hit) return hit;
      try {
        const res = await fetch(req);
        if (res && (res.ok || res.type === 'opaque')) cache.put(req, res.clone()).catch(() => {});
        return res;
      } catch (e) {
        return hit || Response.error();
      }
    })());
    return;
  }

  // Everything else on our own origin: serve the cached copy at once and refresh
  // it in the background.
  event.respondWith((async () => {
    const cache = await caches.open(SHELL_CACHE);
    const hit = await cache.match(req);
    const network = fetch(req).then((res) => {
      if (res && res.ok) cache.put(req, res.clone()).catch(() => {});
      return res;
    }).catch(() => null);
    if (hit) return hit;
    const res = await network;
    return res || Response.error();
  })());
});
