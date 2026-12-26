// Service worker for the customer's ticket page: shows the "order ready"
// notification and opens the ticket when it is tapped. No caching.

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = {};
  }
  const title = typeof data.title === "string" ? data.title : "طلبك جاهز";
  event.waitUntil(
    self.registration.showNotification(title, {
      body: typeof data.body === "string" ? data.body : "",
      tag: typeof data.tag === "string" ? data.tag : "ticket",
      renotify: true,
      requireInteraction: true,
      vibrate: [400, 200, 400, 200, 800],
      lang: "ar",
      dir: "rtl",
      icon: "/icon.svg",
      data: { url: typeof data.url === "string" && (data.url.startsWith("/t/") || data.url.startsWith("/c/")) ? data.url : "/" },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = event.notification.data && event.notification.data.url ? event.notification.data.url : "/";
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((windows) => {
      for (const client of windows) {
        if (new URL(client.url).pathname === url && "focus" in client) return client.focus();
      }
      return self.clients.openWindow(url);
    }),
  );
});
