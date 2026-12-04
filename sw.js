// sw.js - keeps product photos on the visitor's device so repeat visits load them instantly.
// Only images from Google (Drive thumbnails) are cached. Pages/scripts are NOT touched, so updates still arrive normally.
const IMG_CACHE = "tie-images-v2";   // v2: old caches (which could hold broken "not shared yet" photos) are deleted automatically
const MAX_IMAGES = 200;

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil(
  caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith("tie-images-") && k !== IMG_CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim())
));

async function trim(cache) {
  const keys = await cache.keys();
  if (keys.length > MAX_IMAGES) await Promise.all(keys.slice(0, keys.length - MAX_IMAGES).map(k => cache.delete(k)));
}

self.addEventListener("fetch", event => {
  const req = event.request;
  if (req.method !== "GET" || req.destination !== "image") return;
  let url; try { url = new URL(req.url); } catch (e) { return; }
  if (!/^lh[0-9]+\.googleusercontent\.com$/i.test(url.hostname)) return;
  event.respondWith((async () => {
    const cache = await caches.open(IMG_CACHE);
    const hit = await cache.match(req);
    if (hit) return hit;                       // instant from device
    try {
      // CORS fetch so we can SEE the status: only real successful photos are cached (a failed / not-yet-shared photo must never be remembered)
      let res;
      try { res = await fetch(req.url, { mode: "cors", credentials: "omit" }); } catch (e) { res = null; }
      if (res && res.ok) { cache.put(req, res.clone()).then(() => trim(cache)).catch(() => {}); return res; }
      return await fetch(req);                 // fallback: normal request, not cached
    } catch (e) { return Response.error(); }
  })());
});
