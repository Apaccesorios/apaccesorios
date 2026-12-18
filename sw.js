
const CACHE = 'ap-accesorios-v45-selector-buzon';

const FILES = [
  './',
  './index.html',
  './styles.css?v=19-fondo-visor',
  './app.js?v=27-avisos-estables-referidos1-cod1-bonos1',
  './vendor/supabase-2.120.1.js?v=2.120.1',
  './credit-payments.js?v=3',
  './ap-push.js?v=6-reconexion',
  './ap-support.js?v=6-cierre-inactivo',
  './ap-support.css?v=6-botones-alineados',
  './shipping-ui.js?v=3',
  './shipping-ui.css?v=3',
  './product-gallery.js?v=2-previas',
  './product-gallery.css?v=1',
  './ap-profile.js?v=1',
  './ap-profile.css?v=1',
  './ap-notices.js?v=2-sugerencias',
  './ap-suggestions.js?v=2-selector',
  './ap-suggestions.css?v=2-tema',
  './ap-notices.css?v=1',
  './ap-referrals.js?v=3-bonos',
  './ap-cod.js?v=2-bonos',
  './ap-referrals.css?v=1',
  './ap-loan-pilot.css?v=1',
  './ap-loan-pilot.js?v=1',
  './ap-catalog-drafts.css?v=2-archivar',
  './ap-catalog-drafts.js?v=2-archivar',
  './ap-share.js?v=1',
  './ap-install.js?v=1',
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

// Only the versioned, already precached application files are cache-first.
const VERSIONED_FILES = new Set(FILES.filter(file => file.includes('?v='))
  .map(file => new URL(file, self.registration.scope).href));
const START_PAGES = new Set(['./', './index.html']
  .map(file => new URL(file, self.registration.scope).href));

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;

  const url = new URL(event.request.url);

  if (url.origin !== self.location.origin) return;

  const request = event.request;
  const isStart = request.mode === 'navigate' && START_PAGES.has(url.href);

  if (VERSIONED_FILES.has(url.href)) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE);
      return await cache.match(request) || fetch(request);
    })());
    return;
  }

  if (isStart) {
    const cached = caches.open(CACHE).then(cache => cache.match(request))
      .catch(() => undefined);
    // Refresh only the public shell, never authenticated pages or URL parameters.
    const network = fetch(request, { cache: 'no-store' });
    const refresh = network.then(async response => {
      if (response.ok && !response.redirected &&
          response.headers.get('content-type')?.includes('text/html')) {
        const copy = response.clone();
        const cache = await caches.open(CACHE);
        await cache.put(request, copy);
      }
    }).catch(() => {});
    event.waitUntil(refresh);
    event.respondWith((async () => {
      const fallback = await cached;
      if (fallback) {
        return fallback;
      }
      try {
        const response = await network;
        return response.status >= 500 && fallback ? fallback : response;
      } catch (error) {
        if (fallback) return fallback;
        throw error;
      }
    })());
    return;
  }

  // Auth redirects and other URLs use normal browser networking.
  // Do not cache responses for sign-in links or query strings.
  if (request.mode === 'navigate') return;

  event.respondWith((async () => {
    try {
      return await fetch(request);
    } catch {
      const cache = await caches.open(CACHE);
      return await cache.match(request) || Response.error();
    }
  })());
});

// If a browser rotates its push subscription, ask the open signed-in app to repair it.
self.addEventListener('pushsubscriptionchange',event=>{
  event.waitUntil(self.clients.matchAll({type:'window',includeUncontrolled:false})
    .then(clients=>{for(const client of clients)client.postMessage({type:'ap-push-subscription-change'});}));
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
