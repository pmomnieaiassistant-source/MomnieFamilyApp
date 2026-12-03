// Independent desktop scope; network-only, no push handlers, no shared cache writes.
self.addEventListener('install', e => e.waitUntil(self.skipWaiting()));
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
