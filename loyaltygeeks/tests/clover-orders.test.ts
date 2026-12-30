import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { cloverOrderBody, ourOrderNumber } from "@/lib/clover-order";
import { parseOptions } from "@/lib/menu-options";
import { handleCloverEvents, sealToken } from "@/server/clover";
import { cancelOnClover, sendOrderToClover } from "@/server/clover-orders";
import { salesReport } from "@/server/daily-sales";
import { markOrderPaid, placeOrder, setOrderStatus } from "@/server/orders";

type CloverOrder = ReturnType<typeof cloverOrderBody>["orderCart"] & { id: string; payments: { amount: number; result: string }[] };

/** A small fake Clover: keeps the orders it's given. `fail` answers a call differently. */
let onClover: Map<string, CloverOrder>;
let calls: string[];
let made: number;
let fail: (call: string) => Response | "timeout" | "lost" | null;

const total = (o: CloverOrder) =>
  o.lineItems.reduce((s, l) => s + l.price, 0) + (o.discounts ?? []).reduce((s, d) => s + d.amount, 0);

let org: typeof schema.organizations.$inferSelect;
let loc: typeof schema.locations.$inferSelect;
let item: typeof schema.menuItems.$inferSelect;
let merchantId: string;

beforeEach(async () => {
  process.env.CLOVER_APP_ID = "TESTAPP";
  process.env.CLOVER_APP_SECRET = "test-secret";
  onClover = new Map();
  calls = [];
  made = 0;
  fail = () => null;
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubGlobal("fetch", async (url: string, init: RequestInit = {}) => {
    const { pathname } = new URL(url);
    const method = init.method ?? "GET";
    const [what, id] = pathname.split("/").slice(4);
    const call = `${method} ${what}`;
    calls.push(call);
    expect(new Headers(init.headers).get("user-agent")).toBeTruthy();
    const f = fail(call);
    if (f instanceof Response) return f;
    if (f === "timeout") throw new DOMException("timed out", "TimeoutError");
    if (call === "POST atomic_order") {
      const o = { ...JSON.parse(String(init.body)).orderCart, id: `CO${++made}`, payments: [] } as CloverOrder;
      onClover.set(o.id, o);
      if (f === "lost") throw new DOMException("timed out", "TimeoutError");
      return Response.json({ id: o.id, total: total(o) });
    }
    if (call === "POST print_event") return Response.json({ id: "PE1", state: "CREATED" });
    const o = onClover.get(id ?? "");
    if (!o) return new Response("no", { status: 404 });
    if (method === "DELETE") return onClover.delete(o.id), new Response(null, { status: 200 });
    return Response.json({ ...o, payments: { elements: o.payments } });
  });
  [org] = await db.insert(schema.organizations).values({ name: "Pizza Place", slug: `co-${randomUUID()}`, currency: "cad", taxRateBps: 500, freeViaClover: true }).returning();
  [loc] = await db.insert(schema.locations).values({ orgId: org.id, name: "Main", slug: "main", ordersToClover: true }).returning();
  [item] = await db.insert(schema.menuItems).values({ orgId: org.id, name: "Pizza", priceCents: 2000, options: parseOptions("Size (pick one): Small, Large +4") }).returning();
  merchantId = `M${randomUUID().slice(0, 8)}`;
  await db.insert(schema.cloverConnections).values({ orgId: org.id, locationId: loc.id, merchantId, accessToken: await sealToken("tok") });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const place = (paymentMethod: "card" | "pay_at_pickup") =>
  placeOrder({
    orgId: org.id,
    locationId: loc.id,
    channel: "online",
    items: [{ menuItemId: item.id, quantity: 2, choices: [{ group: "Size", choice: "Large" }] }],
    customer: { name: "Ann", phone: "6045559999" },
    notes: "No onions",
    paymentMethod,
  });
const sent = async (id: string) => (await db.select().from(schema.cloverSentOrders).where(eq(schema.cloverSentOrders.orderId, id)))[0];
const customer = async () => (await db.select().from(schema.customers).where(eq(schema.customers.orgId, org.id)))[0]!;

describe("the order Clover gets", () => {
  const base = { number: 7, fulfillment: "delivery", paymentStatus: "unpaid", subtotalCents: 3000, discountCents: 500, taxCents: 125, deliveryFeeCents: 600, tipCents: 200, totalCents: 3425, pickupName: "Ann", notes: null };
  const lines = [{ name: "Tea", choices: null, unitPriceCents: 1000, quantity: 3 }];

  it("adds up to what the customer owes, with reward, tax, delivery and tip", () => {
    const { orderCart } = cloverOrderBody(base, lines, null, "cad");
    expect(total({ ...orderCart, id: "x", payments: [] })).toBe(3425);
    expect(orderCart.taxRemoved).toBe(true);
  });

  it("is recognised as ours, also when Clover drops the reference", () => {
    const { orderCart } = cloverOrderBody(base, lines, null, "cad");
    expect(ourOrderNumber(orderCart)).toBe(7);
    expect(ourOrderNumber({ note: orderCart.note })).toBe(7);
    expect(ourOrderNumber({ note: "Table 7", externalReferenceId: "7" })).toBeNull();
  });
});

describe("sending online orders to Clover", () => {
  it("sends and prints a pay at pickup order once, and counts its sale and points once", async () => {
    const o = await place("pay_at_pickup");
    expect(await sendOrderToClover(o.id)).toBe("Sent to Clover");
    expect(await sendOrderToClover(o.id)).toBeNull();
    expect(calls).toEqual(["POST atomic_order", "POST print_event"]);
    const c = [...onClover.values()][0]!;
    expect(c.lineItems[0]).toEqual({ name: "2 x Pizza", price: 4800, note: "Large" });
    expect(c.note).toContain("Note: No onions");
    expect(total(c)).toBe(o.totalCents);

    // Paid at the register: Clover tells us, and nothing is added.
    const points = (await customer()).pointsBalance;
    c.payments.push({ amount: o.totalCents, result: "SUCCESS" });
    expect(await handleCloverEvents([{ merchantId, kind: "O", id: c.id, type: "UPDATE", ts: null }])).toEqual({ failed: 0 });
    expect((await customer()).pointsBalance).toBe(points);
    expect(await db.select().from(schema.cloverOrders).where(eq(schema.cloverOrders.merchantId, merchantId))).toEqual([]);
    const report = await salesReport(org.id, [loc], { from: null, to: null });
    expect(report.total).toMatchObject({ sales: 1, salesCents: o.totalCents });
  });

  it("waits for card payment, then sends it at $0", async () => {
    const o = await place("card");
    expect(await sendOrderToClover(o.id)).toBeNull();
    await markOrderPaid(o.id, "pi_1");
    expect(await sendOrderToClover(o.id)).toBe("Sent to Clover");
    const c = [...onClover.values()][0]!;
    expect(total(c)).toBe(0);
    expect(c.note).toContain("PAID ONLINE");
  });

  it("does nothing when it's off or Clover isn't connected", async () => {
    const o = await place("pay_at_pickup");
    await db.update(schema.locations).set({ ordersToClover: false }).where(eq(schema.locations.id, loc.id));
    expect(await sendOrderToClover(o.id)).toBeNull();
    await db.update(schema.locations).set({ ordersToClover: true }).where(eq(schema.locations.id, loc.id));
    await db.delete(schema.cloverConnections).where(eq(schema.cloverConnections.merchantId, merchantId));
    expect(await sendOrderToClover(o.id)).toBeNull();
    expect(calls).toEqual([]);
  });

  it("explains a missing permission, and staff can send it again", async () => {
    const o = await place("pay_at_pickup");
    fail = () => new Response("no", { status: 401 });
    expect(await sendOrderToClover(o.id)).toContain("install it again");
    expect((await sent(o.id))!.status).toBe("failed");
    fail = () => null;
    expect(await sendOrderToClover(o.id)).toBeNull(); // not by itself
    expect(await sendOrderToClover(o.id, { staff: true })).toBe("Sent to Clover");
    expect(onClover.size).toBe(1);
  });

  it("isn't sure after a time-out, until Clover's webhook shows the order", async () => {
    const o = await place("pay_at_pickup");
    fail = (c) => (c === "POST atomic_order" ? "lost" : null);
    await sendOrderToClover(o.id);
    expect((await sent(o.id))!.status).toBe("unsure");
    await handleCloverEvents([{ merchantId, kind: "O", id: "CO1", type: "CREATE", ts: null }]);
    expect(await sent(o.id)).toMatchObject({ status: "sent", cloverOrderId: "CO1" });
    // Now staff's button only prints; no second order.
    expect(await sendOrderToClover(o.id, { staff: true })).toBe("Sent to the Clover printer again");
    expect(onClover.size).toBe(1);
  });

  it("says so when it's on Clover but didn't print, or the total is off", async () => {
    fail = (c) => (c === "POST print_event" ? new Response("no printer", { status: 400 }) : null);
    const a = await place("pay_at_pickup");
    expect(await sendOrderToClover(a.id)).toBe("Sent to Clover, but it didn't print");
    expect(await sent(a.id)).toMatchObject({ status: "sent", printed: false });
    fail = (c) => (c === "POST atomic_order" ? Response.json({ id: "COX", total: 1 }) : null);
    const b = await place("pay_at_pickup");
    expect(await sendOrderToClover(b.id)).toContain("but the customer owes");
  });

  it("takes a cancelled order off Clover, unless it was paid there", async () => {
    const a = await place("pay_at_pickup");
    await sendOrderToClover(a.id);
    await setOrderStatus(org.id, a.id, "cancelled");
    expect(await cancelOnClover(a.id)).toBe("It was taken off Clover too");
    expect(onClover.size).toBe(0);
    expect(await cancelOnClover(a.id)).toBeNull();

    const b = await place("pay_at_pickup");
    await sendOrderToClover(b.id);
    [...onClover.values()][0]!.payments.push({ amount: 1, result: "SUCCESS" });
    expect(await cancelOnClover(b.id)).toContain("refund it there");
    expect(onClover.size).toBe(1);
  });
});
