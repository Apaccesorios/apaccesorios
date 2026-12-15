
const CACHE = 'ap-accesorios-v6';

const FILES = [
  './',
  './index.html',
  './styles.css?v=6',
  './app.js?v=6',
  './manifest.webmanifest',
  './icon.svg'
];

// INSTALACIÓN DE LA NUEVA VERSIÓN
self.addEventListener('install', event => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);

      await cache.addAll(FILES);

      await self.skipWaiting();
    })()
  );
});

// ACTIVACIÓN Y LIMPIEZA DE CACHÉS ANTIGUAS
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

// CARGA DE ARCHIVOS: PRIMERO INTERNET, DESPUÉS CACHÉ
self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;

  const url = new URL(event.request.url);

  // No interceptar solicitudes de otros dominios.
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    (async () => {
      try {
        const response = await fetch(event.request);

        if (response && response.ok) {
          const cache = await caches.open(CACHE);

          await cache.put(
            event.request,
            response.clone()
          );
        }

        return response;
      } catch (error) {
        const cachedResponse = await caches.match(
          event.request
        );

        if (cachedResponse) {
          return cachedResponse;
        }

        if (event.request.mode === 'navigate') {
          const index = await caches.match('./index.html');

          if (index) return index;
        }

        return Response.error();
      }
    })()
  );
});
