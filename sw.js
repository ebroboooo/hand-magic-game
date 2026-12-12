// Service worker for ألعاب الحركة.
//
// The shell is cached so the app opens with no network, and every file is asked
// for from the network first with the cache as the offline fallback. That is
// deliberate: there is no hand-bumped version string to forget, so a returning
// player can never be served an old main.js or an old game while a new build is
// live. The one thing cached for good is the pose and hand models from the CDN,
// whose URLs are already versioned.
const SHELL_CACHE = 'hm-shell';
const RUNTIME_CACHE = 'hm-models';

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

  // The models come from a CDN under versioned URLs: keep them, that is what
  // makes a second round playable offline.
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

  // Everything of ours: network first, cache only when the network is gone.
  event.respondWith((async () => {
    const cache = await caches.open(SHELL_CACHE);
    try {
      const res = await fetch(req);
      if (res && res.ok) cache.put(req, res.clone()).catch(() => {});
      return res;
    } catch (e) {
      const hit = (await cache.match(req)) ||
        (req.mode === 'navigate' ? (await cache.match('./index.html')) || (await cache.match('./')) : null);
      return hit || Response.error();
    }
  })());
});
