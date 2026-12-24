// ClipMill service worker: makes the site installable and lets it open offline once visited.
// - The page is network first, so every deploy shows up on a plain reload; the cached copy is only an offline fallback.
// - Only same-origin requests are touched: Polar (licence, checkout), jsDelivr and Hugging Face go straight to the network.
// - The return URL from Polar (?bought=…&customer_session_token=…) is never cached.
const CACHE = 'clipmill-v3';
const SHELL = ['./', 'manifest.webmanifest', 'pwa.js', 'fr.js', 'icons/icon-192.png', 'icons/icon-512.png'];

self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(
  // only ClipMill's own old caches: the caption model (over 130 MB) and other tools' caches live on this same origin
  caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('clipmill-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));

self.addEventListener('fetch', e => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== 'GET' || u.origin !== location.origin) return;
  if (r.mode === 'navigate') {
    e.respondWith(fetch(r).then(res => {
      if (res.ok && !u.search && u.pathname === new URL('./', location).pathname) {   // the app page only: privacy.html took its place offline
        const copy = res.clone(); caches.open(CACHE).then(c => c.put('./', copy)); }
      return res;
    }).catch(() => caches.match('./')));
  } else if (u.pathname.includes('/vendor/')) {   // versioned file names: once here, never fetched again
    e.respondWith(caches.match(r).then(hit => hit || fetch(r).then(res => { if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(r, copy)); } return res; })));
  } else if (['/manifest.webmanifest', '/pwa.js', '/fr.js', '/icons/'].some(p => u.pathname.includes(p))) {
    e.respondWith(fetch(r).catch(() => caches.match(r)));   // small files: fresh when online, cached offline
  }
  // anything else (videos, clips being exported…) is left to the browser
});
