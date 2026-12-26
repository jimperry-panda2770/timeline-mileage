// The app moved to sb-timeline-mileage. Phones that had the old app pick this up by themselves.
// It clears only the old app's offline copies, shows the moved page once, then removes itself. Saved trips are never touched.
// The new app's copies are named timeline-mileage-v17 and later, so only these exact old names are cleared.
const OLD = ['timeline-mileage-v1', 'timeline-mileage-v2', 'timeline-mileage-v3'];
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const name of OLD) await caches.delete(name);
  await self.registration.unregister();
  for (const page of await self.clients.matchAll({ type: 'window', includeUncontrolled: true })) if (page.url.startsWith(self.registration.scope)) page.navigate(page.url).catch(() => {});
})()));
