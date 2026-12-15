
const CACHE = 'ap-accesorios-v5';

const FILES = [
  './',
  './index.html',
  './styles.css',
  './app.js?v=5',
  './manifest.webmanifest',
  './icon.svg'
];

// Instalar la nueva versión
self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE).then(cache => cache.addAll(FILES))
  );

  self.skipWaiting();
});

// Activar la nueva versión y eliminar cachés anteriores
self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys =>
      Promise.all(
        keys
          .filter(key => key.startsWith('ap-accesorios-') && key !== CACHE)
          .map(key => caches.delete(key))
      )
    )
  );

  self.clients.claim();
});

// Primero intenta obtener los archivos actualizados de internet
self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;

  const url = new URL(event.request.url);

  if (url.origin !== self.location.origin) return;

  event.respondWith(
    fetch(event.request)
      .then(response => {
        if (response && response.ok) {
          const copia = response.clone();

          caches.open(CACHE).then(cache => {
            cache.put(event.request, copia);
          });
        }

        return response;
      })
      .catch(async () => {
        const archivoGuardado = await caches.match(event.request);

        if (archivoGuardado) {
          return archivoGuardado;
        }

        if (event.request.mode === 'navigate') {
          const inicio = await caches.match('./index.html');
          if (inicio) return inicio;
        }

        return Response.error();
      })
  );
});
