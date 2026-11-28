// =====================================================================
// sw.js — the "service worker": a small helper the phone keeps so the app
// opens even with no signal. It only stores the app's own files (screens,
// icons). Family data is NOT stored here — Firestore keeps its own offline
// copy and syncs it. Change VERSION to force phones to refresh the files.
// =====================================================================
const VERSION = 'ftf-v3';
const SHELL = ['/', '/manifest.webmanifest', '/icon-192.png', '/icon-512.png'];

// Install: save the basic app files AND the built script/style files the
// page uses (their names change on every build, so read them from the page).
// Without this, the very first visit would not work offline.
self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(VERSION);
    await cache.addAll(SHELL);
    const html = await (await cache.match('/')).text();
    const assets = [...new Set(html.match(/\/assets\/[^"'\s>]+/g) || [])];
    await cache.addAll(assets);
    // The tabs that load on demand (History, Calendar, Net Worth…) are named
    // inside the main script as "./Name-1a2b3c.js". Save those too, so every
    // tab opens with no signal — except the large Excel library, which is
    // only needed to download a file.
    const extra = new Set();
    for (const a of assets.filter((x) => x.endsWith('.js'))) {
      const js = await (await cache.match(a)).text();
      for (const m of js.match(/\.\/[\w.-]+\.js/g) || []) if (!m.startsWith('./exceljs')) extra.add('/assets/' + m.slice(2));
    }
    await cache.addAll([...extra]);
    await self.skipWaiting();
  })());
});

// Activate: delete files saved by older versions.
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  // Leave alone: anything not GET, other websites (Firebase, Google sign-in,
  // the receipt reader) and Firebase's own /__/ sign-in pages.
  if (req.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/__/')) return;

  // Pages: try the network first (to get updates); with no signal, use the saved copy.
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => { const copy = res.clone(); caches.open(VERSION).then((c) => c.put('/', copy)); return res; })
        .catch(() => caches.match('/'))
    );
    return;
  }

  // Built files (/assets/…) never change once published (their names change
  // instead), so use the saved copy if there is one, else fetch and save it.
  if (url.pathname.startsWith('/assets/')) {
    event.respondWith(
      caches.match(req).then((hit) => hit || fetch(req).then((res) => {
        const copy = res.clone();
        caches.open(VERSION).then((c) => c.put(req, copy));
        return res;
      }))
    );
    return;
  }

  // Everything else (icons, manifest): network first, saved copy as backup.
  event.respondWith(fetch(req).catch(() => caches.match(req)));
});
