// Trailrise service worker: lets the website open offline.
// Page files are network first (with a short timeout) so updates arrive,
// and fall back to the copy kept here. /api/ is never touched.

const VERSION = '3';
const SHELL_CACHE = 'trailrise-shell-v' + VERSION;
const NETWORK_TIMEOUT_MS = 3000;

// Paths are relative to this file, so the app works under any folder.
const PRECACHE = [
  './',
  './index.html',
  './app.css',
  './auth.css',
  './config.js',
  './native.js',
  './cloud.js',
  './auth.js',
  './app.js',
  './manifest.webmanifest',
  './fonts/schibsted-latin.woff2',
  './fonts/schibsted-latin-ext.woff2',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/maskable-512.png',
  './icons/apple-touch-icon.png',
  './icons/favicon-32.png',
  './icons/icon.svg'
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL_CACHE);
    // One missing or failing file must not stop the install.
    await Promise.all(PRECACHE.map(async (path) => {
      try {
        const response = await fetch(new URL(path, self.registration.scope), { cache: 'reload' });
        if (response.ok) await cache.put(new URL(path, self.registration.scope), response);
      } catch (e) {
        // optional file missing or offline: skip it
      }
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keep = [SHELL_CACHE];
    const names = await caches.keys();
    await Promise.all(names
      .filter((name) => name.startsWith('trailrise-') && !keep.includes(name))
      .map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});

function withTimeout(promise, ms) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), ms);
    promise.then((value) => { clearTimeout(timer); resolve(value); },
                 (err) => { clearTimeout(timer); reject(err); });
  });
}

function isApi(url) {
  return url.pathname.includes('/api/');
}

async function networkFirst(request) {
  const cache = await caches.open(SHELL_CACHE);
  try {
    const response = await withTimeout(fetch(request), NETWORK_TIMEOUT_MS);
    if (response && response.ok) cache.put(request, response.clone());
    return response;
  } catch (e) {
    const cached = await cache.match(request, { ignoreSearch: false });
    if (cached) return cached;
    if (request.mode === 'navigate') {
      const shell = await cache.match(new URL('./index.html', self.registration.scope));
      if (shell) return shell;
    }
    throw e;
  }
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);

  // Never touch the server API (sign in, sync, photos).
  if (url.origin === self.location.origin && isApi(url)) return;

  if (url.origin === self.location.origin) {
    event.respondWith(networkFirst(request));
  }
});
