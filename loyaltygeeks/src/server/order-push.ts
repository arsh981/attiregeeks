import "server-only";
import { and, eq, gt, isNull, or, sql } from "drizzle-orm";
import { db, schema } from "@/db";

/**
 * Browser notifications for new online orders (Web Push, RFC 8030 + VAPID, RFC 8292). The push
 * carries no content: the browser wakes up our service worker (dashboard/orders-sw.js), which asks
 * us for the order. So order details never pass through Google, Apple or Mozilla.
 */

const HOSTS = [/^fcm\.googleapis\.com$/, /\.push\.services\.mozilla\.com$/, /\.notify\.windows\.com$/, /\.push\.apple\.com$/];

/** Only real push services: the address comes from the browser, and our server calls it. */
export function isPushEndpoint(v: unknown): v is string {
  if (typeof v !== "string" || v.length > 1000 || !URL.canParse(v)) return false;
  const u = new URL(v);
  return u.protocol === "https:" && !u.port && HOSTS.some((h) => h.test(u.hostname));
}

const ALG = { name: "ECDSA", namedCurve: "P-256" } as const;
const b64 = (v: ArrayBuffer | string) => Buffer.from(v as string).toString("base64url");

/** The key pair, made the first time it's needed. Changing it would silence every device until its page is opened again. */
export async function pushKey() {
  const read = async () => (await db.select().from(schema.pushKeys).where(eq(schema.pushKeys.id, 1)))[0];
  const have = await read();
  if (have) return have;
  const pair = (await crypto.subtle.generateKey(ALG, true, ["sign", "verify"])) as CryptoKeyPair;
  const publicKey = b64((await crypto.subtle.exportKey("raw", pair.publicKey)) as ArrayBuffer);
  const privateJwk = (await crypto.subtle.exportKey("jwk", pair.privateKey)) as JsonWebKey;
  await db.insert(schema.pushKeys).values({ id: 1, publicKey, privateJwk }).onConflictDoNothing();
  return (await read())!; // whichever request got there first
}

async function vapidHeader(endpoint: string, key: Awaited<ReturnType<typeof pushKey>>) {
  const claims = {
    aud: new URL(endpoint).origin,
    exp: Math.floor(Date.now() / 1000) + 12 * 3600,
    sub: process.env.APP_URL?.startsWith("https://") ? process.env.APP_URL : "https://hub.attiregeeks.com/loyalty",
  };
  const body = `${b64(JSON.stringify({ typ: "JWT", alg: "ES256" }))}.${b64(JSON.stringify(claims))}`;
  const priv = await crypto.subtle.importKey("jwk", key.privateJwk, ALG, false, ["sign"]);
  const sig = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, priv, new TextEncoder().encode(body));
  return `vapid t=${body}.${b64(sig)}, k=${key.publicKey}`;
}

const S = schema.orderPushSubscriptions;

export async function saveSubscription(v: { endpoint: string; sessionId: string; orgId: string; locationId: string | null }) {
  const { sessionId, orgId, locationId } = v;
  await db.insert(S).values(v).onConflictDoUpdate({ target: S.endpoint, set: { sessionId, orgId, locationId } });
}

/** Wake every device that wants this order: still signed in, still on the team, and allowed to see that location. */
export async function pushNewOrder(orderId: string) {
  const M = schema.memberships;
  const subs = await db
    .select({ id: S.id, endpoint: S.endpoint })
    .from(schema.orders)
    .innerJoin(S, and(eq(S.orgId, schema.orders.orgId), or(isNull(S.locationId), eq(S.locationId, schema.orders.locationId))))
    .innerJoin(schema.sessions, and(eq(schema.sessions.id, S.sessionId), gt(schema.sessions.expiresAt, sql`now()`)))
    .innerJoin(
      M,
      and(eq(M.userId, schema.sessions.userId), eq(M.orgId, S.orgId), or(isNull(M.locationId), eq(M.locationId, schema.orders.locationId))),
    )
    .where(eq(schema.orders.id, orderId));
  if (!subs.length) return 0;
  const key = await pushKey();
  const sent = await Promise.all(
    subs.map(async (s) => {
      try {
        const res = await fetch(s.endpoint, {
          method: "POST",
          // An order is worth hearing about for an hour if the device was offline.
          headers: { authorization: await vapidHeader(s.endpoint, key), ttl: "3600", urgency: "high", "content-length": "0" },
          signal: AbortSignal.timeout(10_000),
        });
        // Gone: notifications were turned off in the browser, or it was uninstalled.
        if (res.status === 404 || res.status === 410) await db.delete(S).where(eq(S.id, s.id));
        else if (!res.ok) console.error(`[order push] ${new URL(s.endpoint).hostname} answered ${res.status}`, (await res.text()).slice(0, 300));
        return res.ok;
      } catch (e) {
        console.error("[order push] failed", e);
        return false;
      }
    }),
  );
  return sent.filter(Boolean).length;
}
