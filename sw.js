
const CACHE = 'ap-accesorios-header-redes-v76';

const FILES = [
  './',
  './index.html',
  './styles.css?v=39-header-redes',
  './ap-purchase-proof.js?v=1',
  './ap-transfer.js?v=4-confirmacion',
  './app.js?v=57-credito-directo',
  './ap-captcha-config.js?v=3',
  './ap-guest-challenge.js?v=2',
  './ap-guest-review.js?v=2-fotos',
  './ap-review-photos.js?v=1',
  './ap-guest-support.js?v=2-tema',
  './ap-guest-faq.js?v=3-credito-directo',
  './ap-overlay-dismiss.js?v=1',
  './ap-guest-support.css?v=1',
  './ap-holiday-delivery.js?v=1',
  './ap-guest-checkout.js?v=22-credito-directo',
  './ap-guest-checkout.css?v=10-visual',
  './ap-customer-spacing.css?v=1',
  './ap-public-catalog.css?v=21-opciones',
  './ap-public-catalog.js?v=17-filtros',
  './ap-product-share.js?v=2-compra-ficha',
  './vendor/supabase-2.120.1.js?v=2.120.1',
  './credit-payments.js?v=5-cuotas-vigentes',
  './ap-push.js?v=8-campana',
  './ap-support.js?v=9-opciones',
  './ap-support.css?v=10-opciones',
  './shipping-ui.js?v=5-festivos',
  './shipping-ui.css?v=4-guia-texto',
  './product-gallery.js?v=4-fotos-ligeras',
  './product-gallery.css?v=2-vitrina',
  './ap-profile.js?v=2-reintentar',
  './ap-profile.css?v=3-compacto',
  './ap-notices.js?v=5-posventa',
  './ap-suggestions.js?v=5-foco',
  './ap-suggestions.css?v=2-tema',
  './ap-notices.css?v=3-invitado',
  './ap-referrals.js?v=7-usados',
  './ap-cod.js?v=2-bonos',
  './ap-referrals.css?v=3-usados',
  './ap-loan-pilot.css?v=1',
  './ap-loan-pilot.js?v=2-foco',
  './ap-catalog-drafts.css?v=2-archivar',
  './ap-catalog-drafts.js?v=2-archivar',
  './ap-share.js?v=1',
  './ap-posventa.js?v=3-resueltos',
  './ap-inbox-clear.js?v=1',
  './ap-customer-inbox.js?v=2-limpiar',
  './ap-customer-directory.js?v=2-limpiar',
  './ap-focus.js?v=1',
  './ap-focus.css?v=2',
  './ap-care-visual.css?v=1',
  './ap-visual-polish.css?v=4-ayuda-invitado',
  './ap-back.js?v=2-visor',
  './ap-back.css?v=3-header',
  './ap-customer-directory.css?v=2-limpiar',
  './ap-guest-inbox.js?v=2-limpiar',
  './ap-posventa.css?v=1',
  './ap-install.js?v=5-confirmar',
  './admin-stats.js?v=2-cuotas-vigentes',
  './ap-credit-export.js?v=1',
  './ap-manual-credit.js?v=1',
  './admin-stats.css?v=1',
  './manifest.webmanifest?v=3',
  './ap-icon-180.png?v=3',
  './ap-icon-192.png?v=3',
  './ap-icon-512.png?v=3',
  './ap-icon-maskable-512.png?v=3',
  './icon.svg?v=3',
  './icon.svg'
];

// ==================================================
// INSTALACIÓN DE LA NUEVA VERSIÓN
// ==================================================

self.addEventListener('install', event => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);

      // Reuse immutable versioned assets from the previous installation.
      // Always fetch the entry document and anything with a new version.
      const previous = (await caches.keys()).filter(key =>
        key.startsWith('ap-accesorios-') && key !== CACHE).reverse();
      const sources = await Promise.all(previous.map(key => caches.open(key)));
      const missing = [];
      await Promise.all(FILES.map(async file => {
        const request = new Request(file, { cache: 'reload' });
        if (file.includes('?v=')) {
          for (const prior of sources) {
            const saved = await prior.match(request);
            if (saved?.ok) { await cache.put(request, saved); return; }
          }
        }
        missing.push(request);
      }));
      if (missing.length) await cache.addAll(missing);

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

// Only immutable, public product thumbnails. Keep this bounded cache across app releases.
const PRODUCT_PHOTOS='ap-public-product-previews-v1';
const PRODUCT_CDN='https://edazffbsoslkwprogdiv.supabase.co';
function publicThumbnail(request,url){
  if(request.destination!=='image'||url.search||url.hash)return false;
  if(url.origin===PRODUCT_CDN)
    return request.mode==='cors'&&request.credentials!=='include'&&/^\/storage\/v1\/object\/public\/productos\/[a-z0-9_-]+-apw440v1\.webp$/i.test(url.pathname);
  const assets=new URL('./catalog-previews/',self.registration.scope);
  return url.origin===assets.origin&&url.pathname.startsWith(assets.pathname)&&/^[a-z0-9_-]+\.(?:png|jpe?g|webp)-v1\.webp$/i.test(url.pathname.slice(assets.pathname.length));
}
function servePublicThumb(event){
  const req=event.request;
  const result=(async()=>{
    let cache;
    try{
      cache=await caches.open(PRODUCT_PHOTOS);
      const hit=await cache.match(req);
      if(hit)return {response:hit};
    }catch{}
    const response=await fetch(req);
    const bytes=Number(response.headers.get('Content-Length'));
    if(!cache||response.status!==200||response.redirected||
      !response.headers.get('Content-Type')?.startsWith('image/webp')||bytes<1||bytes>200000)
      return {response};
    const copy=response.clone();
    const write=cache.put(req,copy).then(async()=>{
      const keys=await cache.keys();
      await Promise.all(keys.slice(0,Math.max(0,keys.length-120)).map(key=>cache.delete(key)));
    }).catch(()=>{});
    return {response,write};
  })();
  event.respondWith(result.then(x=>x.response));
  event.waitUntil(result.then(x=>x.write).catch(()=>{}));
}
self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;

  const url = new URL(event.request.url);

  if(publicThumbnail(event.request,url)){servePublicThumb(event);return;}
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
    // Prefer the latest public shell online. Keep a short offline/slow-network fallback.
    const network = fetch(request, { cache: 'no-store' });
    const usable = response => response.ok && !response.redirected &&
      response.headers.get('content-type')?.includes('text/html');
    const refresh = network.then(async response => {
      if (usable(response)) {
        const copy = response.clone();
        const cache = await caches.open(CACHE);
        await cache.put(request, copy);
      }
    }).catch(() => {});
    event.waitUntil(refresh);
    event.respondWith((async () => {
      const fallback = await cached;
      if (!fallback) return network;
      let timer;
      try {
        const response = await Promise.race([
          network,
          new Promise(resolve => { timer = setTimeout(() => resolve(null), 1500); })
        ]);
        return response && (usable(response) || response.redirected) ? response : fallback;
      } catch {
        return fallback;
      } finally {
        clearTimeout(timer);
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
