
const CACHE = 'ap-accesorios-v10';

const FILES = [
  './',
  './index.html',
  './styles.css?v=10',
  './app.js?v=10',
  './manifest.webmanifest',
  './icon.svg'
];

// ==================================================
// INSTALACIÓN DE LA NUEVA VERSIÓN
// ==================================================

self.addEventListener('install', event => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);

      await cache.addAll(
        FILES.map(file =>
          new Request(file, { cache: 'reload' })
        )
      );

      await self.skipWaiting();
    })()
  );
});

// ==================================================
// ELIMINAR VERSIONES ANTERIORES
// ==================================================

self.addEventListener('activate', event => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();

      await Promise.all(
        keys
          .filter(key =>
            key.startsWith('ap-accesorios-') &&
            key !== CACHE
          )
          .map(key => caches.delete(key))
      );

      await self.clients.claim();
    })()
  );
});

// ==================================================
// CARGAR ARCHIVOS ACTUALIZADOS
// ==================================================

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;

  const url = new URL(event.request.url);

  if (url.origin !== self.location.origin) return;

  event.respondWith(
    (async () => {
      try {
        const response = await fetch(
          event.request,
          { cache: 'no-store' }
        );

        if (response.ok) {
          const cache = await caches.open(CACHE);

          await cache.put(
            event.request,
            response.clone()
          );
        }

        return response;

      } catch (error) {
        const cache = await caches.open(CACHE);

        const cachedResponse = await cache.match(
          event.request
        );

        if (cachedResponse) {
          return cachedResponse;
        }

        if (event.request.mode === 'navigate') {
          const index = await cache.match('./index.html');

          if (index) return index;
        }

        return Response.error();
      }
    })()
  );
});
