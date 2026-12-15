const CACHE_PREFIX = "careeros-static-";
const BUILD_ID = new URL(self.location.href).searchParams.get("v")?.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 32) || "current";
const CACHE_NAME = `${CACHE_PREFIX}${BUILD_ID}`;
const OFFLINE_URL = "/offline.html";
const OFFLINE_LOGO_URL = "/careeros-logo.png";
const VERSIONED_ASSET = /^\/assets\/.+-[A-Za-z0-9_-]{8,}\.(?:js|css|woff2?|ttf|otf|png|webp|svg)$/i;

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll([OFFLINE_URL, OFFLINE_LOGO_URL])));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(
      keys
        .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
        .map((key) => caches.delete(key)),
    )).then(() => self.clients.claim()),
  );
});

self.addEventListener("message", (event) => {
  if (event.data?.type === "SKIP_WAITING") void self.skipWaiting();
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === "navigate") {
    event.respondWith(fetch(request).catch(async () => {
      const offline = await caches.match(OFFLINE_URL);
      return offline ?? Response.error();
    }));
    return;
  }

  if (url.pathname === OFFLINE_LOGO_URL) {
    event.respondWith(caches.open(CACHE_NAME).then(async (cache) => {
      const cached = await cache.match(OFFLINE_LOGO_URL);
      return cached ?? fetch(request);
    }));
    return;
  }

  if (!VERSIONED_ASSET.test(url.pathname)) return;

  event.respondWith(caches.open(CACHE_NAME).then(async (cache) => {
    const cached = await cache.match(request);
    if (cached) return cached;

    const response = await fetch(request);
    if (response.ok && !response.headers.has("set-cookie")) {
      await cache.put(request, response.clone());
    }
    return response;
  }));
});
