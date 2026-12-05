// ClipMill service worker: makes the site installable and lets it open offline once visited.
// - The page is network first, so every deploy shows up on a plain reload; the cached copy is only an offline fallback.
// - Only same-origin requests are touched: Polar (licence, checkout), jsDelivr and Hugging Face go straight to the network.
// - The return URL from Polar (?bought=…&customer_session_token=…) is never cached.
const CACHE = 'clipmill-v1';
const SHELL = ['./', 'manifest.webmanifest', 'pwa.js', 'icons/icon-192.png', 'icons/icon-512.png'];

self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));

self.addEventListener('fetch', e => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== 'GET' || u.origin !== location.origin) return;
  if (r.mode === 'navigate') {
    e.respondWith(fetch(r).then(res => {
      if (res.ok && !u.search) { const copy = res.clone(); caches.open(CACHE).then(c => c.put('./', copy)); }
      return res;
    }).catch(() => caches.match('./')));
  } else if (['/manifest.webmanifest', '/pwa.js', '/icons/'].some(p => u.pathname.includes(p))) {
    e.respondWith(fetch(r).catch(() => caches.match(r)));   // small files: fresh when online, cached offline
  }
  // anything else (videos, clips being exported…) is left to the browser
});
