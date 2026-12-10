// Counts the bytes and requests of every fetch the page and its workers make, so each map engine
// is measured the same way (MapLibre and the ArcGIS SDK both read in workers, which the page's
// resource timing does not see). It changes no request and caches nothing.
// Data: release files (/data/), stack files (/stacks/), the KG (/api/), under any origin prefix.
let data = { bytes: 0, requests: 0 };
let code = { bytes: 0, requests: 0 };
const isData = (url) => /\/(data|stacks|api)\//.test(new URL(url).pathname) || !url.startsWith(self.location.origin);

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("message", (e) => {
  if (e.data?.type === "stats") e.ports[0]?.postMessage({ data, code });
  if (e.data?.type === "reset") { data = { bytes: 0, requests: 0 }; code = { bytes: 0, requests: 0 }; }
});
self.addEventListener("fetch", (e) => {
  const url = e.request.url;
  if (!url.startsWith("http")) return;
  const bucket = isData(url) ? data : code;
  e.respondWith((async () => {
    const res = await fetch(e.request);
    bucket.requests++;
    // A HEAD answer carries the file's length and no body.
    if (e.request.method === "HEAD") return res;
    const len = Number(res.headers.get("content-length"));
    if (Number.isFinite(len) && res.headers.has("content-length")) bucket.bytes += len;
    else if (res.body) {
      // No length (a chunked or compressed answer): count the body as it streams through.
      const [a, b] = res.body.tee();
      (async () => { const r = b.getReader(); for (;;) { const { done, value } = await r.read(); if (done) break; bucket.bytes += value.length; } })();
      return new Response(a, { status: res.status, statusText: res.statusText, headers: res.headers });
    }
    return res;
  })());
});
