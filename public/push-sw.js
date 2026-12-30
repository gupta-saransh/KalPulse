/* Loaded by the generated service worker. Shows reminders and opens the app on tap. */
self.addEventListener("push", (event) => {
  let message = {};
  try {
    message = event.data?.json() ?? {};
  } catch {
    // Something must be shown for every push, or the iPhone cancels the permission.
  }
  event.waitUntil(
    self.registration.showNotification(message.title || "KalPulse", {
      body: message.body || "Time to log a meal.",
      tag: message.tag,
      icon: "/icons/icon-192.png",
      data: { url: message.url || "/" },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || "/", self.location.origin).href;
  event.waitUntil(
    (async () => {
      const [open] = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      if (!open) return self.clients.openWindow(url);
      await open.focus();
      return open.navigate(url).catch(() => undefined);
    })(),
  );
});
