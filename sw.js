// Retired cache identifier: holocron-static-v4.0.19-padawan-seasonal-defense
// Older retired cache identifier: holocron-static-v4.0.8-gac-parameters
// Previous cache: holocron-static-v4.3.6-seigneur-slot-comparison
// Previous Visionnaire cache: holocron-static-v4.4.42-visionnaire-diagnostics
// Previous cache: holocron-static-v4.4.82-acolyte-weak-donor-recipient
// Previous cache: holocron-static-v4.4.98-batched-mod-engine
const CACHE_NAME = 'holocron-static-__HOLOCRON_BUILD_ID__';
const STATIC_ASSETS = [
  './',
  './index.html',
  './blue-gac/index.html',
  './blue-gac/blue-gac.css?v=4.1.4',
  './blue-gac/blue-gac.js?v=4.1.4',
  './blue-gac/gac-audit.js?v=4.1.4',
  './blue-gac/gac-catalog.json?v=4.1.2',
  './assets/image/padawan.png',
  './assets/image/jpeg.jpg',
  './app.css?v=4.1.4-defense-percent-diagnostics',
  './visionnaire.css?v=4.1.61-kyber-refresh',
  './holocron-system.css?v=4.0.0-disciple-clarity',
  './entrance.css?v=4.0.48-cinematic-restore',
  './interface-adapter.js?v=4.0.49-cinematic-restore',
  './modules/build-identity.js?v=1.0.0-build-identity',
  './gac-usage.js?v=3.6.0-gac-freshness',
  './modules/seigneur-gac.js?v=1.2.0-indexed-priority',
  './modules/mod-engine.js?v=0.3.34-crinolo-defense-components',
  './modules/optimizer-progression.mjs?v=1.0.1-profile-base-id',
  './vendor/crinolo-stat-calc.mjs?v=1.0.0-crinolo-maintained',
  './vendor/CRINOLO-LICENSE.txt',
  './modules/search-index.js?v=1.0.0-incremental-prefix-cache',
  './modules/faction-catalog.js?v=1.0.0-gamedata-factions',
  './statCalcData/factionData.json',
  './modules/core.js?v=4.2.50-background-crinolo',
  './modules/acolyte.js?v=3.4.10-empty-donor-fastpath',
  './modules/disciple.js?v=3.5.10-validated-gear-speed',
  './modules/seigneur.js?v=3.9.20-exact-profile-speed',
  './modules/seigneur-impact.js?v=1.0.2-partial-impact-status',
  './modules/visionnaire.js?v=4.1.93-exact-speed-prefilter',
  './modules/runtime.js?v=3.7.1-visionnaire-page',
  './optimizer-worker.mjs?v=3.6.4-profile-base-id',
  './python/optimizer.py?v=3.5.20-profile-coverage',
  './python/kyber_data.py?v=3.4.4-cache-sync',
  './python/optimizer_profiles.json?v=3.4.4-cache-sync',
  './python/kyber_profiles.json?v=3.4.4-cache-sync',
  './assets/backgrounds/holocron-gate.jpg',
  './assets/backgrounds/perso.jpg',
  './assets/backgrounds/yavin-temple-entrance-v2.svg',
  './assets/holocrons/sith-holocron.svg',
  './assets/holocrons/jedi-blue-holocron.svg',
  './assets/holocrons/jedi-blue-reference.jpg',
  './assets/sith-sprite.webp',
  './assets/icons/holocron-192.png',
  './assets/icons/holocron-512.png'
];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.addAll(STATIC_ASSETS)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith('holocron-static-') && key !== CACHE_NAME).map(key => caches.delete(key)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET') return;

  // Le catalogue Raw est cross-origin : traiter ce cas avant le filtre same-origin.
  if (url.hostname === 'raw.githubusercontent.com' &&
      url.pathname.endsWith('/Selimna-Holocron/main/blue-gac/gac-catalog.json')) {
    event.respondWith(fetch(request).then(response => {
      if (response.ok) {
        const copy = response.clone();
        caches.open(CACHE_NAME).then(cache => cache.put(request, copy)).catch(() => {});
      }
      return response;
    }).catch(async () => (await caches.match(request)) ||
      (await caches.match(new URL('./blue-gac/gac-catalog.json?v=4.1.2', self.registration.scope)))));
    return;
  }

  if (url.origin !== self.location.origin || url.searchParams.has('ally')) return;

  if (url.pathname.endsWith('/blue-gac/gac-catalog.json')) {
    event.respondWith(fetch(request).then(response => {
      if (response.ok) {
        const copy = response.clone();
        caches.open(CACHE_NAME).then(cache => cache.put(request, copy)).catch(() => {});
      }
      return response;
    }).catch(async () => (await caches.match(request)) ||
      (await caches.match(new URL('./blue-gac/gac-catalog.json?v=4.1.2', self.registration.scope)))));
    return;
  }
  if (request.mode === 'navigate') {
    event.respondWith(fetch(request).then(response => {
      if (response.ok) {
        const copy = response.clone();
        caches.open(CACHE_NAME).then(cache => cache.put(request, copy)).catch(() => {});
      }
      return response;
    }).catch(async () => {
      const cached = await caches.match(request);
      if (cached) return cached;
      const fallbackUrl = url.pathname.includes('/blue-gac')
        ? new URL('./blue-gac/index.html', self.registration.scope)
        : new URL('./index.html', self.registration.scope);
      return (await caches.match(fallbackUrl)) || Response.error();
    }));
    return;
  }
  event.respondWith(caches.match(request).then(cached => cached || fetch(request).then(response => {
    if (response.ok && (request.destination === 'script' || request.destination === 'style' || request.destination === 'image' || url.pathname.endsWith('.json') || url.pathname.endsWith('.mjs') || url.pathname.endsWith('.py'))) {
      const copy = response.clone();
      caches.open(CACHE_NAME).then(cache => cache.put(request, copy));
    }
    return response;
  })));
});
