const C = "duo-v21-20261230";
const SHELL = ["./", "index.html", "app.js", "config.js", "icon.svg", "manifest.webmanifest", "icon-512.png"];
self.addEventListener("install", (e) => { e.waitUntil(caches.open(C).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: "reload" })))).then(() => self.skipWaiting())); });
self.addEventListener("activate", (e) => { e.waitUntil(caches.keys().then((k) => Promise.all(k.filter((x) => x !== C).map((x) => caches.delete(x)))).then(() => self.clients.claim())); });
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin) return;
  e.respondWith(fetch(e.request, { cache: "no-cache" }).then((r) => { const cp = r.clone(); caches.open(C).then((c) => c.put(e.request, cp)); return r; }).catch(() => caches.match(e.request)));
});
self.addEventListener("push", (e) => {
  const d = e.data ? e.data.json() : {};
  // Like Muse/WhatsApp notifications: round partner DP at the side
  // (icon — Android/Chrome circle-crops it), small Duo rings badge
  // below it, message text max 2 lines, no extra buttons/text.
  // iOS note: Apple controls web-push styling and shows the app
  // icon; the DP/badge layout applies on Android/Chrome.
  // No invented text: empty body stays empty (iOS minimal format
  // sends the message as title only).
  const body = d.body ? String(d.body).split("\n").slice(-2).join("\n") : "";
  const opts = {
    ...(body ? { body } : {}),
    icon: d.icon || "icon-512.png",
    badge: "icon-512.png", // existing Duo icon; badge-96.png is local-only (binary cannot go via connector push)
    tag: d.tag || "duo-msg",
    renotify: true,
    timestamp: Date.now(),
    vibrate: [60],
    data: { url: "./" },
  };
  if (d.image) opts.image = d.image;
  e.waitUntil((async () => {
    await self.registration.showNotification(d.title || "DUO", opts);
    try { if (d.count && navigator.setAppBadge) await navigator.setAppBadge(d.count); } catch {}
  })());
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  try { if (navigator.clearAppBadge) navigator.clearAppBadge(); } catch {}
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((l) => (l[0] ? l[0].focus() : self.clients.openWindow("./"))));
});
