// Lumen service worker: shows push notifications and opens the app when one is clicked.
// No caching of pages or data (nothing private is stored on the device by this worker).
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

// Phase P: the share menu posts to /share-target. Keep a shared image in the Cache Storage and open
// the page with the text in its address (the page reads the image back and starts a new chat).
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'POST' || url.pathname !== '/share-target') return;
  event.respondWith((async () => {
    const form = await event.request.formData();
    const params = new URLSearchParams();
    for (const k of ['title', 'text', 'url']) if (form.get(k)) params.set(k, String(form.get(k)).slice(0, 4000));
    const image = form.get('image');
    if (image && typeof image !== 'string' && image.size) {
      const cache = await caches.open('lumen-share');
      await cache.put(`/shared/${Date.now()}`, new Response(image, { headers: { 'content-type': image.type, 'x-file-name': encodeURIComponent(image.name || 'shared-image.jpg') } }));
      params.set('image', '1');
    }
    return Response.redirect(`/share-target?${params}`, 303);
  })());
});

self.addEventListener('push', (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { data = { title: 'Lumen', body: event.data ? event.data.text() : '' }; }
  event.waitUntil(self.registration.showNotification(data.title || 'Lumen', {
    body: data.body || '',
    icon: '/pwa-icon/192',
    badge: '/pwa-icon/96',
    tag: data.id || undefined,
    data: { url: data.url || '/' },
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || '/', self.location.origin);
  // Only ever opens pages of this site.
  if (url.origin !== self.location.origin) return;
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of windows) {
      if (new URL(client.url).origin === url.origin) {
        await client.focus();
        if ('navigate' in client) await client.navigate(url.href).catch(() => {});
        return;
      }
    }
    await self.clients.openWindow(url.href);
  })());
});
