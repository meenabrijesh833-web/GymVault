// GymVault no longer uses a PWA / service worker.
// This self-uninstalling worker replaces the previous caching worker: it clears every cache,
// unregisters itself, and reloads open tabs once so existing visitors return cleanly to the
// plain website with no stale cached assets.
self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    try {
      const keys = await caches.keys();
      await Promise.all(keys.map((key) => caches.delete(key)));
    } catch (_err) {
      // ignore cache cleanup failures
    }
    try {
      await self.registration.unregister();
    } catch (_err) {
      // ignore unregister failures
    }
    try {
      const clients = await self.clients.matchAll({ type: 'window' });
      clients.forEach((client) => client.navigate(client.url));
    } catch (_err) {
      // ignore client reload failures
    }
  })());
});
