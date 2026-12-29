import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPublicKey, randomUUID, verify } from "node:crypto";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import type { AuthContext } from "@/lib/auth";
import { isPushEndpoint, pushKey, pushNewOrder, saveSubscription } from "@/server/order-push";
import { markOrderPaid, placeOrder, recordInStoreSale, setOrderStatus } from "@/server/orders";
import { getWaitingOrders } from "@/server/queries";

type Loc = typeof schema.locations.$inferSelect;
let org: typeof schema.organizations.$inferSelect;
let a: Loc, b: Loc;
let itemId: string;
const calls: { url: string; init: RequestInit }[] = [];
let answer = 201;

beforeEach(async () => {
  calls.length = 0;
  answer = 201;
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return new Response(null, { status: answer });
  });
  [org] = await db.insert(schema.organizations).values({ name: "Test Cafe", slug: `t-${randomUUID()}` }).returning();
  [a, b] = await db
    .insert(schema.locations)
    .values([{ orgId: org.id, name: "A", slug: "a" }, { orgId: org.id, name: "B", slug: "b" }])
    .returning();
  [{ id: itemId }] = await db.insert(schema.menuItems).values({ orgId: org.id, name: "Latte", priceCents: 500 }).returning();
});
afterEach(() => vi.unstubAllGlobals());

const order = (loc: Loc, paymentMethod: "card" | "pay_at_pickup" = "pay_at_pickup") =>
  placeOrder({
    orgId: org.id, locationId: loc.id, channel: "online", paymentMethod,
    items: [{ menuItemId: itemId, quantity: 1 }], customer: { name: "Ann", email: `${randomUUID()}@x.test` },
  });

async function device(opts: { scope?: Loc; wants?: Loc; expired?: boolean; member?: boolean } = {}) {
  const [u] = await db.insert(schema.users).values({ email: `${randomUUID()}@x.test`, name: "S", passwordHash: "x" }).returning();
  if (opts.member !== false) await db.insert(schema.memberships).values({ userId: u.id, orgId: org.id, locationId: opts.scope?.id });
  const sessionId = randomUUID();
  await db.insert(schema.sessions).values({ id: sessionId, userId: u.id, expiresAt: new Date(Date.now() + (opts.expired ? -1 : 1) * 3600_000) });
  const endpoint = `https://fcm.googleapis.com/fcm/send/${randomUUID()}`;
  await saveSubscription({ endpoint, sessionId, orgId: org.id, locationId: opts.wants?.id ?? null });
  return { endpoint, sessionId };
}

describe("which orders ring", () => {
  const waiting = async (scope: Loc | null, loc?: Loc) =>
    (await getWaitingOrders({ org, locationScope: scope?.id ?? null } as AuthContext, loc?.id)).map((o) => o.id);

  it("rings for unstarted online orders, per location, and only once a card order is paid", async () => {
    const oa = await order(a);
    const ob = await order(b, "card");
    await recordInStoreSale({ orgId: org.id, locationId: a.id, amountCents: 500, customer: { email: "c@x.test" } });
    expect(await waiting(null)).toEqual([oa.id]);
    await markOrderPaid(ob.id, "pi_1");
    expect(await waiting(null)).toEqual([ob.id, oa.id]);
    expect(await waiting(null, b)).toEqual([ob.id]);
    // Someone limited to A can't listen in on B.
    expect(await waiting(a, b)).toEqual([oa.id]);
    await setOrderStatus(org.id, oa.id, "preparing");
    await setOrderStatus(org.id, ob.id, "cancelled");
    expect(await waiting(null)).toEqual([]);
  });

  it("gives up on an order nobody touched for 12 hours", async () => {
    const o = await order(a);
    await db.update(schema.orders).set({ createdAt: new Date(Date.now() - 13 * 3600_000) }).where(eq(schema.orders.id, o.id));
    expect(await waiting(null)).toEqual([]);
  });
});

describe("order notifications", () => {
  it("reach the devices for that location, and nobody who shouldn't get them", async () => {
    const all = await device();
    const atA = await device({ scope: a });
    const wantsA = await device({ wants: a });
    await device({ wants: b });
    await device({ scope: b });
    await device({ expired: true });
    await device({ member: false });
    expect(await pushNewOrder((await order(a)).id)).toBe(3);
    expect(calls.map((c) => c.url).sort()).toEqual([all, atA, wantsA].map((d) => d.endpoint).sort());
  });

  it("are signed for the push service and carry no order details", async () => {
    const d = await device();
    await pushNewOrder((await order(a)).id);
    const { init } = calls[0];
    expect(init.body).toBeUndefined();
    const h = init.headers as Record<string, string>;
    const [, jwt, k] = /^vapid t=(.+), k=(.+)$/.exec(h.authorization)!;
    const key = await pushKey();
    expect(k).toBe(key.publicKey);
    const [head, claims, sig] = jwt.split(".");
    const { kty, crv, x, y } = key.privateJwk;
    const pub = createPublicKey({ key: { kty, crv, x, y } as never, format: "jwk" });
    expect(verify("sha256", Buffer.from(`${head}.${claims}`), { key: pub, dsaEncoding: "ieee-p1363" }, Buffer.from(sig, "base64url"))).toBe(true);
    expect(JSON.parse(Buffer.from(claims, "base64url").toString()).aud).toBe(new URL(d.endpoint).origin);
  });

  it("stop after logging out, and forget a device the push service says is gone", async () => {
    const d = await device();
    await db.delete(schema.sessions).where(eq(schema.sessions.id, d.sessionId));
    const o = await order(a);
    expect(await pushNewOrder(o.id)).toBe(0);
    expect(calls).toHaveLength(0);
    await device();
    answer = 410;
    expect(await pushNewOrder(o.id)).toBe(0);
    expect(await db.select().from(schema.orderPushSubscriptions).where(eq(schema.orderPushSubscriptions.orgId, org.id))).toEqual([]);
  });

  it("only ever call real push services", () => {
    expect(isPushEndpoint("https://web.push.apple.com/abc")).toBe(true);
    expect(isPushEndpoint("https://updates.push.services.mozilla.com/wpush/v2/x")).toBe(true);
    for (const bad of ["http://fcm.googleapis.com/x", "https://fcm.googleapis.com.evil.test/x", "https://fcm.googleapis.com:8443/x", "https://evil.test/", "x", null]) {
      expect(isPushEndpoint(bad)).toBe(false);
    }
  });
});
