/* Web Push berjalan tanpa tab aplikasi aktif. Tidak menyimpan/cache data akun. */
self.addEventListener("install", event => event.waitUntil(self.skipWaiting()));
self.addEventListener("activate", event => event.waitUntil(self.clients.claim()));
self.addEventListener("push", event => {
  let payload;
  try { payload = event.data?.json(); } catch { return; }
  if (!payload || typeof payload.title !== "string") return;
  if (payload.expires_at && Date.parse(payload.expires_at) <= Date.now()) return;
  event.waitUntil(self.registration.showNotification(payload.title, {
    body: payload.body || "", icon: "/brand/kita-pesan-mark.svg", badge: "/brand/kita-pesan-mark.svg",
    tag: payload.tag || "kitapesan-order", data: { route: payload.route || "/orders" },
    requireInteraction: Boolean(payload.urgent),
  }));
});
self.addEventListener("notificationclick", event => {
  event.notification.close();
  const route = event.notification.data?.route;
  const url = new URL(typeof route === "string" ? route : "/orders", self.location.origin);
  if (url.origin !== self.location.origin) return;
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const existing = windows.find(client => new URL(client.url).origin === url.origin);
    if (existing) { await existing.navigate(url.href); await existing.focus(); }
    else await self.clients.openWindow(url.href);
  })());
});
