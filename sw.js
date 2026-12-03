const CACHE = "mhr-v10";
const PRECACHE = ["index.html", "tailwind.css", "styles.css", "manifest.json", "icons/icon-192.png", "icons/icon-512.png", "og-cover.jpg"];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(PRECACHE)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key)))).then(() => self.clients.claim())
  );
});

function put(request, response) {
  const copy = response.clone();
  caches.open(CACHE).then((cache) => cache.put(request, copy)).catch(() => {});
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/")) return;

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then((response) => { put(new Request("index.html"), response); return response; })
        .catch(() => caches.match("index.html"))
    );
    return;
  }

  if (/\.(?:png|jpe?g|webp|svg|ico|woff2?)$/i.test(url.pathname)) {
    event.respondWith(
      caches.match(request).then((hit) => hit || fetch(request).then((response) => {
        if (response.ok) put(request, response);
        return response;
      }))
    );
    return;
  }

  if (/\.(?:js|css|json)$/i.test(url.pathname)) {
    event.respondWith(
      fetch(request)
        .then((response) => { if (response.ok) put(request, response); return response; })
        .catch(() => caches.match(request))
    );
  }
});

