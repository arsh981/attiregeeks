/**
 * Service worker for order alerts: shows a notification when an online order arrives, even with
 * the dashboard closed, and tells open dashboard pages to look right away. The push itself is
 * empty (see server/order-push.ts), so it asks for the order here.
 */
export function GET() {
  const base = process.env.BASE_PATH ?? "";
  return new Response(SW.replaceAll("__BASE__", JSON.stringify(base)), {
    headers: {
      "content-type": "text/javascript; charset=utf-8",
      "cache-control": "no-cache",
      "service-worker-allowed": `${base}/dashboard`,
    },
  });
}

const SW = `
const BASE = __BASE__;
const ORDERS = BASE + "/dashboard/orders";

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

const pages = async () =>
  (await self.clients.matchAll({ type: "window", includeUncontrolled: true })).filter((c) => new URL(c.url).pathname.startsWith(BASE + "/dashboard"));

async function waiting() {
  try {
    const sub = await self.registration.pushManager.getSubscription();
    const res = await fetch(BASE + "/api/orders/waiting", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ endpoint: sub && sub.endpoint }),
    });
    return res.ok ? (await res.json()).orders : null;
  } catch {
    return null;
  }
}

async function onPush() {
  for (const c of await pages()) c.postMessage("lg-new-order");
  const orders = await waiting();
  // Browsers want a notification for every push, so there is always one.
  let title = "New online order";
  let body = "Open Orders to see it";
  let tag = "order";
  if (orders && orders.length) {
    const o = orders[0];
    title = "New online order #" + o.number;
    body = o.location + " · " + (o.delivery ? "Delivery" : "Pickup") + " · " + o.total;
    if (orders.length > 1) body += "\\n" + orders.length + " orders are waiting";
    tag = "order-" + o.id;
  } else if (orders) {
    body = "Someone has already started it";
  }
  await self.registration.showNotification(title, { body, tag, renotify: true, requireInteraction: true, vibrate: [300, 150, 300, 150, 300] });
}
self.addEventListener("push", (e) => e.waitUntil(onPush()));

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  e.waitUntil(
    (async () => {
      const open = await pages();
      const c = open.find((p) => new URL(p.url).pathname === ORDERS) || open[0];
      if (!c) return self.clients.openWindow(ORDERS);
      await c.focus();
      if (new URL(c.url).pathname !== ORDERS) await c.navigate(ORDERS).catch(() => self.clients.openWindow(ORDERS));
    })(),
  );
});
`;
