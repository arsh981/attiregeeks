/**
 * Service worker for the staff scanner: keeps the scanner and its scripts on the phone so it
 * still opens with no wifi. Scans made offline are queued by the page itself (see offline.ts).
 */
export function GET() {
  const base = process.env.BASE_PATH ?? "";
  const js = SW.replaceAll("__BASE__", JSON.stringify(base));
  return new Response(js, {
    headers: {
      "content-type": "text/javascript; charset=utf-8",
      "cache-control": "no-cache",
      // Lets the worker control /scanner itself, not just /scanner/...
      "service-worker-allowed": `${base}/`,
    },
  });
}

const SW = `
const BASE = __BASE__;
const CACHE = "lg-scanner-v1";
const START = BASE + "/scanner";

self.addEventListener("install", (e) => {
  self.skipWaiting();
  e.waitUntil(
    fetch(START)
      .then((res) => (res.ok && !res.redirected ? caches.open(CACHE).then((c) => c.put(START, res)) : null))
      .catch(() => {}),
  );
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("lg-scanner-") && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

const OFFLINE_HTML =
  '<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>Offline</title>' +
  '<body style="background:#020617;color:#fff;font-family:system-ui;display:grid;place-items:center;height:100vh;margin:0;text-align:center">' +
  '<div><h1 style="font-size:20px">You\\'re offline</h1><p style="opacity:.6">Open the scanner home to keep scanning. Scans sync when wifi is back.</p>' +
  '<a href="' + START + '" style="color:#a78bfa">Open scanner</a></div>';

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;

  // Build files never change once published: cache first.
  if (url.pathname.startsWith(BASE + "/_next/static/")) {
    e.respondWith(
      caches.match(req).then((hit) => hit || fetch(req).then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
        return res;
      })),
    );
    return;
  }

  // Scanner pages: always fresh when online, last copy (or the scanner home) when not.
  if (req.mode === "navigate" && url.pathname.startsWith(START)) {
    e.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok && !res.redirected) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
          return res;
        })
        .catch(() =>
          caches.match(req, { ignoreSearch: true })
            .then((hit) => hit || caches.match(START))
            .then((hit) => hit || new Response(OFFLINE_HTML, { headers: { "content-type": "text/html" } })),
        ),
    );
  }
});
`;
