/** This browser's side of order notifications. The server's side is server/order-push.ts. */

export type PushState = "on" | "blocked" | "unsupported" | "failed";

const supported = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

const send = (base: string, method: "POST" | "DELETE", body: object) =>
  fetch(`${base}/api/orders/alerts`, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

/** Ask to show notifications. Must run from a press. */
export async function askToNotify() {
  if (supported() && Notification.permission === "default") await Notification.requestPermission().catch(() => {});
}

/** Sign this browser up, or refresh its sign-up (it ends with the login). Never asks for permission. */
export async function connectPush(base: string, orgId: string, locationId: string | null): Promise<PushState> {
  if (!supported()) return "unsupported";
  if (Notification.permission !== "granted") return "blocked";
  try {
    await navigator.serviceWorker.register(`${base}/dashboard/orders-sw.js`, { scope: `${base}/dashboard` });
    const reg = await navigator.serviceWorker.ready;
    const res = await fetch(`${base}/api/orders/alerts`);
    if (!res.ok) return "failed";
    const { key } = (await res.json()) as { key: string };
    let sub = await reg.pushManager.getSubscription();
    if (sub && keyOf(sub) !== key) {
      await sub.unsubscribe();
      sub = null;
    }
    sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
    return (await send(base, "POST", { endpoint: sub.endpoint, orgId, locationId })).ok ? "on" : "failed";
  } catch (e) {
    console.warn("[order alerts] notifications aren't available", e);
    return "failed";
  }
}

export async function disconnectPush(base: string) {
  if (!supported()) return;
  const reg = await navigator.serviceWorker.getRegistration(`${base}/dashboard`);
  const sub = await reg?.pushManager.getSubscription();
  if (!sub) return;
  await send(base, "DELETE", { endpoint: sub.endpoint }).catch(() => {});
  await sub.unsubscribe();
}

/** Show a sample, so staff can check the device itself lets notifications through. */
export async function sampleNotification(base: string) {
  if (!supported() || Notification.permission !== "granted") return;
  const reg = await navigator.serviceWorker.getRegistration(`${base}/dashboard`);
  await reg?.showNotification("Test: new online order", { body: "Real orders look like this", tag: "order-test" });
}

function keyOf(sub: PushSubscription) {
  const k = sub.options.applicationServerKey;
  if (!k) return "";
  return btoa(String.fromCharCode(...new Uint8Array(k))).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}
