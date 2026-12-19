// Service worker: permet instal·lar l'app i obrir-la sense connexió.
// Primer prova la xarxa (per tenir sempre l'última versió) i, si no hi ha connexió, fa servir la còpia guardada.
const CACHE = 'basquet-v1';
const FILES = ['./', 'index.html', 'app.js', 'style.css', 'firebase-config.js', 'vendor/firebase.js', 'manifest.webmanifest', 'icons/icon-192.png'];

self.addEventListener('install', ev => {
  ev.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', ev => {
  ev.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', ev => {
  const url = new URL(ev.request.url);
  if (ev.request.method !== 'GET' || url.origin !== location.origin) return; // Firebase va directe
  ev.respondWith(
    fetch(ev.request).then(res => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(ev.request, copy)); }
      return res;
    }).catch(() => caches.match(ev.request, { ignoreSearch: true }).then(r => r || caches.match('index.html')))
  );
});
