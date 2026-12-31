const CACHE_NAME = 'my-khata-cache-v4.11';
const CORE_ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './icon-192.png',
  './icon-512.png'
];
const CDN_ASSETS = [
  'https://cdn.jsdelivr.net/npm/jspdf@2.5.1/dist/jspdf.umd.min.js',
  'https://cdn.jsdelivr.net/npm/jspdf-autotable@3.8.2/dist/jspdf.plugin.autotable.min.js',
  'https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      await cache.addAll(CORE_ASSETS);
      // Best-effort pre-cache CDN libraries so PDF & Excel work 100% offline
      await Promise.allSettled(
        CDN_ASSETS.map(async (url) => {
          try {
            const resp = await fetch(url, { mode: 'cors' });
            if (resp && resp.ok) await cache.put(url, resp);
          } catch (e) {}
        })
      );
    })
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  // Skip Google Apps Script / sync endpoints
  if (url.hostname.includes('script.google.com') || url.hostname.includes('googleusercontent.com')) {
    return;
  }

  // Network-first for HTML & manifest so GitHub code updates appear immediately while keeping offline fallback
  const isHtmlOrManifest =
    req.mode === 'navigate' ||
    url.pathname.endsWith('/') ||
    url.pathname.endsWith('.html') ||
    url.pathname.endsWith('manifest.json');

  if (isHtmlOrManifest) {
    event.respondWith(
      fetch(req)
        .then((resp) => {
          if (resp && resp.ok) {
            const cleanClone = resp.clone();
            const reqClone = url.search ? resp.clone() : null;
            const cleanReq = new Request(url.origin + url.pathname);
            caches.open(CACHE_NAME).then((cache) => {
              cache.put(cleanReq, cleanClone);
              if (reqClone) cache.put(req, reqClone);
            });
          }
          return resp;
        })
        .catch(() =>
          caches.match(req, { ignoreSearch: true }).then((cached) => {
            if (cached) return cached;
            const isHtmlNav =
              req.mode === 'navigate' ||
              url.pathname.endsWith('/') ||
              url.pathname.endsWith('.html');
            if (isHtmlNav) {
              return caches.match('./index.html', { ignoreSearch: true });
            }
            return new Response('', { status: 503 });
          })
        )
    );
    return;
  }

  // Cache-first for icons and CDN libraries
  event.respondWith(
    caches.match(req, { ignoreSearch: true }).then((cached) => {
      if (cached) return cached;
      return fetch(req)
        .then((resp) => {
          if (resp && resp.ok) {
            const clone = resp.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, clone));
          }
          return resp;
        })
        .catch(() => new Response('', { status: 503, statusText: 'Offline' }));
    })
  );
});
