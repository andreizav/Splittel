// Keeps the start page for the moments without a network. Bills and the API are never cached here:
// the page itself remembers the bills this phone has opened.
const CACHE = "splittel-2";
const SHELL = "/";

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.add(SHELL)));
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) => Promise.all(names.filter((n) => n !== CACHE).map((n) => caches.delete(n))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  if (event.request.mode !== "navigate") return;
  const { pathname, origin } = new URL(event.request.url);
  const ours = pathname === "/" || pathname === "/new" || pathname.startsWith("/b/");
  if (origin !== location.origin || !ours) return;
  event.respondWith(
    fetch(event.request)
      .then((response) => {
        if (pathname === "/" && response.ok) {
          const copy = response.clone();
          event.waitUntil(caches.open(CACHE).then((cache) => cache.put(SHELL, copy)));
        }
        return response;
      })
      .catch(async () => (await caches.match(SHELL)) ?? Response.error())
  );
});
