const CACHE = "life-os-shell-v2";
const SHELL = ["/", "/login", "/manifest.webmanifest", "/icons/icon-192.png", "/icons/icon-512.png"];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key)))).then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/")) return;
  event.respondWith(
    fetch(request)
      .then((response) => {
        const copy = response.clone();
        caches.open(CACHE).then((cache) => cache.put(request, copy)).catch(() => undefined);
        return response;
      })
      .catch(() => caches.match(request).then((cached) => cached || caches.match("/"))),
  );
});

self.addEventListener("push", (event) => {
  event.waitUntil(
    (async () => {
      let data = { title: "NOTIFICATION", body: "LIFE OS", url: "/", tag: "lifeos-hourly" };
      try {
        data = { ...data, ...(event.data ? event.data.json() : {}) };
      } catch {
        data.body = event.data ? event.data.text() : data.body;
      }
      const tag = data.tag || "lifeos-hourly";
      const clientsList = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      const visible = clientsList.filter((client) => client.visibilityState === "visible");
      if (visible.length > 0) {
        visible.forEach((client) => client.postMessage({ type: "system-notification", ...data, tag }));
        return;
      }
      await self.registration.showNotification(data.title || "NOTIFICATION", {
        body: data.body,
        icon: "/icons/icon-192.png",
        badge: "/icons/icon-192.png",
        tag,
        renotify: false,
        data: { url: data.url || "/" },
      });
    })(),
  );
});

self.addEventListener("notificationclick", (event) => {
  const tag = event.notification.tag;
  const url = event.notification.data?.url || "/";
  event.notification.close();
  event.waitUntil(
    (async () => {
      const shown = await self.registration.getNotifications();
      shown.filter((item) => !tag || item.tag === tag).forEach((item) => item.close());
      const clientsList = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const client of clientsList) {
        if ("focus" in client) {
          await client.focus();
          if ("navigate" in client) {
            try {
              await client.navigate(url);
            } catch {
              // Focusing the existing window is enough if navigation is blocked.
            }
          }
          return;
        }
      }
      await self.clients.openWindow(url);
    })(),
  );
});
