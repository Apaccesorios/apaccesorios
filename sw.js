
const CACHE = 'ap-accesorios-v32-icono-ap';

const FILES = [
  './',
  './index.html',
  './styles.css?v=18-barra-contraste',
  './app.js?v=21-cerrar-foto',
  './credit-payments.js?v=3',
  './ap-push.js?v=5',
  './ap-support.js?v=6-cierre-inactivo',
  './ap-support.css?v=6-botones-alineados',
  './shipping-ui.js?v=3',
  './shipping-ui.css?v=3',
  './product-gallery.js?v=1',
  './product-gallery.css?v=1',
  './ap-profile.js?v=1',
  './ap-profile.css?v=1',
  './ap-notices.js?v=1',
  './ap-notices.css?v=1',
  './ap-loan-pilot.css?v=1',
  './ap-loan-pilot.js?v=1',
  './ap-catalog-drafts.css?v=1',
  './ap-catalog-drafts.js?v=1',
  './admin-stats.js?v=1',
  './admin-stats.css?v=1',
  './manifest.webmanifest?v=2',
  './ap-icon-180.png',
  './ap-icon-192.png',
  './ap-icon-512.png',
  './icon.svg?v=2',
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

// Payload and click destinations are intentionally limited to this app.
self.addEventListener('push', event => {
  let data;
  try { data = event.data?.json(); } catch {}
  const body = typeof data?.body === 'string' ? data.body.slice(0, 120) : 'Tienes una novedad en la app.';
  const tag = typeof data?.tag === 'string' && /^[a-f0-9-]{36}$/i.test(data.tag) ? data.tag : undefined;
  event.waitUntil(self.registration.showNotification('AP ACCESORIOS', {
    body, tag, icon: new URL('./icon.svg', self.registration.scope).href
  }));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  event.waitUntil((async () => {
    const app = new URL('./', self.registration.scope);
    const clients = await self.clients.matchAll({type:'window',includeUncontrolled:true});
    const existing = clients.find(client => client.url.startsWith(app.href));
    return existing ? existing.focus() : self.clients.openWindow(app.href);
  })());
});
