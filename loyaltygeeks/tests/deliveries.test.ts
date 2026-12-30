import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { cleanAddress, type DeliverySettings } from "@/lib/delivery";
import { cleanHours, isOpen, nextOpening } from "@/lib/hours";
import { formatOptions, parseOptions, priceChoices } from "@/lib/menu-options";
import { checkKeys, doorDashJwt, openKeys, sealKeys } from "@/server/couriers";
import { bookDriver, cancelDriver, customerQuote, deliveryOffered, syncDeliveries } from "@/server/deliveries";
import { markOrderPaid, placeOrder } from "@/server/orders";

const HOME = cleanAddress({ street: "1 Beach Ave", unit: "4", city: "Vancouver", region: "bc", postalCode: "v6k1a1", country: "CA" });
const STORE = cleanAddress({ street: "123 Main St", unit: "", city: "Vancouver", region: "BC", postalCode: "V6B 1A1", country: "CA" });
const settings: DeliverySettings = { enabled: true, courier: "cheapest", feeCents: null, minOrderCents: 1000, prepMinutes: 20, address: STORE, postcodes: [] };

let org: typeof schema.organizations.$inferSelect;
let loc: typeof schema.locations.$inferSelect;
let item: typeof schema.menuItems.$inferSelect;

/** Fake courier servers. A handler can be swapped per test. */
type Reply = { status?: number; body: unknown } | "timeout";
type Handler = (req: { method: string; path: string; body: Record<string, unknown> }) => Reply;
let uber: Handler;
let doordash: Handler;
const calls: string[] = [];

const uberOk: Handler = ({ method, path }) => {
  if (path.endsWith("/delivery_quotes")) return { body: { id: "dqt_1", fee: 900, currency: "cad", dropoff_eta: new Date(Date.now() + 40 * 60_000).toISOString() } };
  if (method === "POST" && path.endsWith("/deliveries")) return { body: { id: "del_1", status: "pending", fee: 900, tracking_url: "https://uber.test/t", live_mode: true } };
  if (path.endsWith("/cancel")) return { body: { id: "del_1", status: "canceled" } };
  return { body: { id: "del_1", status: "dropoff", courier: { name: "Sam R.", phone_number: "+16045550000" }, tracking_url: "https://uber.test/t" } };
};
const ddOk: Handler = ({ path, body }) => {
  const ref = body.external_delivery_id ?? decodeURIComponent(path.split("/")[4] ?? "");
  if (path === "/drive/v2/quotes") return { body: { external_delivery_id: ref, fee: 700, currency: "CAD", delivery_status: "quote" } };
  if (path.endsWith("/accept")) return { body: { external_delivery_id: ref, fee: 700, delivery_status: "created", tracking_url: "https://dd.test/t" } };
  return { status: 404, body: { message: "Unknown delivery" } };
};

beforeEach(async () => {
  calls.length = 0;
  uber = uberOk;
  doordash = ddOk;
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const u = new URL(url);
    if (u.host === "auth.uber.com") return Response.json({ access_token: "tok", expires_in: 3600 });
    const name = u.host === "api.uber.com" ? "uber" : u.host === "openapi.doordash.com" ? "doordash" : null;
    if (!name) throw new Error(`unexpected request to ${url}`);
    calls.push(`${name} ${init.method} ${u.pathname.split("/").at(-1)}`);
    const r = (name === "uber" ? uber : doordash)({ method: init.method!, path: u.pathname, body: init.body ? JSON.parse(String(init.body)) : {} });
    if (r === "timeout") throw new DOMException("timed out", "TimeoutError");
    return Response.json(r.body, { status: r.status ?? 200 });
  });
  [org] = await db.insert(schema.organizations).values({ name: "Pizza Place", slug: `d-${randomUUID()}`, currency: "cad", taxRateBps: 500 }).returning();
  [loc] = await db.insert(schema.locations).values({ orgId: org.id, name: "Main", slug: "main", phone: "6045551234", delivery: settings }).returning();
  [item] = await db
    .insert(schema.menuItems)
    .values({ orgId: org.id, name: "Pizza", priceCents: 2000, options: parseOptions("Size (pick one): Small, Large +4\nExtras: Cheese +1.50") })
    .returning();
  await db.insert(schema.courierConnections).values([
    { orgId: org.id, locationId: loc.id, courier: "uber", keys: sealKeys({ customerId: "c", clientId: "i", clientSecret: "s" }) },
    { orgId: org.id, locationId: loc.id, courier: "doordash", keys: sealKeys({ developerId: "d", keyId: "k", signingSecret: "c2VjcmV0" }) },
  ]);
});
afterEach(() => vi.unstubAllGlobals());

const order = (over = {}) =>
  placeOrder({
    orgId: org.id,
    locationId: loc.id,
    channel: "online",
    items: [{ menuItemId: item.id, quantity: 1, choices: [{ group: "Size", choice: "Large" }] }],
    customer: { name: "Ann", phone: "6045559999" },
    paymentMethod: "card",
    delivery: { address: HOME, feeCents: 700, tipCents: 300 },
    ...over,
  });
const paidOrder = async () => {
  const o = await order();
  await markOrderPaid(o.id, "pi_1");
  return o;
};
const deliveryOf = async (id: string) => (await db.select().from(schema.deliveries).where(eq(schema.deliveries.orderId, id)))[0];
const orderOf = async (id: string) => (await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0];

describe("delivery orders", () => {
  it("adds the fee (taxed) and tip (untaxed), and gives points on the food only", async () => {
    const o = await paidOrder();
    expect(o).toMatchObject({ subtotalCents: 2400, deliveryFeeCents: 700, tipCents: 300, taxCents: 155, totalCents: 3555, pointsEarned: 240, fulfillment: "delivery" });
    const [c] = await db.select().from(schema.customers).where(eq(schema.customers.orgId, org.id));
    expect(c.totalSpentCents).toBe(2555);
    const [line] = await db.select().from(schema.orderItems).where(eq(schema.orderItems.orderId, o.id));
    expect(line).toMatchObject({ choices: "Large", unitPriceCents: 2400 });
  });

  it("refuses pay at pickup, a missing phone, small orders, closed stores and missing choices", async () => {
    await expect(order({ paymentMethod: "pay_at_pickup" })).rejects.toThrow(/paid online/);
    await expect(order({ customer: { name: "Ann", email: "a@x.test" } })).rejects.toThrow(/phone/);
    await expect(order({ items: [{ menuItemId: item.id, quantity: 1 }] })).rejects.toThrow(/Choose one: Size/);
    await db.update(schema.locations).set({ delivery: { ...settings, minOrderCents: 5000 } }).where(eq(schema.locations.id, loc.id));
    await expect(order()).rejects.toThrow(/start at \$50/);
    const today = new Date().getUTCDay();
    const closed = Array.from({ length: 7 }, (_, i) => (i === (today + 3) % 7 ? { open: "10:00", close: "11:00" } : null));
    await db.update(schema.locations).set({ hours: closed }).where(eq(schema.locations.id, loc.id));
    await expect(order({ delivery: null })).rejects.toThrow(/closed/);
  });
});

describe("prices", () => {
  it("charges the cheapest courier's price, or the store's own fee", async () => {
    expect(await customerQuote(org, loc, HOME, 2400)).toMatchObject({ feeCents: 700 });
    expect(await customerQuote(org, { ...loc, delivery: { ...settings, courier: "uber" } }, HOME, 2400)).toMatchObject({ feeCents: 900, etaMinutes: 40 });
    expect(await customerQuote(org, { ...loc, delivery: { ...settings, feeCents: 500 } }, HOME, 2400)).toMatchObject({ feeCents: 500 });
  });

  it("tells the customer when nobody can deliver there, or prices are in another currency", async () => {
    uber = doordash = () => ({ status: 400, body: { message: "address undeliverable" } });
    await expect(customerQuote(org, loc, HOME, 2400)).rejects.toThrow(/can't get a driver to that address/);
    uber = uberOk;
    await expect(customerQuote({ ...org, currency: "usd" }, loc, HOME, 2400)).rejects.toThrow(/isn't available/);
  });

  it("keeps an own driver inside the store's postal codes", async () => {
    const own = { ...loc, delivery: { ...settings, courier: "own" as const, feeCents: 400, postcodes: ["V6K"] } };
    expect(await customerQuote(org, own, HOME, 2400)).toEqual({ feeCents: 400, etaMinutes: null });
    await expect(customerQuote(org, own, STORE, 2400)).rejects.toThrow(/outside our delivery area/);
  });

  it("is offered only where that location takes cards", async () => {
    process.env.STRIPE_SECRET_KEY = "sk_test_x";
    try {
      expect(await deliveryOffered(loc)).toBe("no");
      expect(await deliveryOffered({ ...loc, stripeAccountId: "acct_1", stripeCardPaymentsActive: true })).toBe("yes");
    } finally {
      delete process.env.STRIPE_SECRET_KEY;
    }
  });
});

describe("booking a driver", () => {
  it("won't book for an unpaid order", async () => {
    const o = await order();
    await expect(bookDriver(org.id, o.id)).rejects.toThrow(/isn't paid/);
    expect(calls).toEqual([]);
  });

  it("books the cheapest, once, even when pressed twice", async () => {
    const o = await paidOrder();
    const [a, b] = await Promise.all([bookDriver(org.id, o.id), bookDriver(org.id, o.id)]);
    expect([a, b].filter(Boolean)).toEqual(["DoorDash is sending a driver ($7.00)"]);
    expect(calls.filter((c) => c.endsWith("accept"))).toHaveLength(1);
    expect(await deliveryOf(o.id)).toMatchObject({ status: "booked", courier: "doordash", costCents: 700, externalId: `${o.id}-1` });
  });

  it("goes to the next courier when the first says no", async () => {
    doordash = (r) => (r.path.endsWith("/accept") ? { status: 400, body: { message: "no dashers" } } : ddOk(r));
    const o = await paidOrder();
    expect(await bookDriver(org.id, o.id)).toMatch(/^Uber is sending/);
  });

  it("never asks a second courier when the first may have said yes, and finds that booking on retry", async () => {
    doordash = (r) => (r.path.endsWith("/accept") ? "timeout" : ddOk(r));
    const o = await paidOrder();
    await bookDriver(org.id, o.id);
    expect(await deliveryOf(o.id)).toMatchObject({ status: "unsure", courier: "doordash" });
    expect(calls).not.toContain("uber POST deliveries");
    calls.length = 0;
    doordash = () => ({ body: { external_delivery_id: `${o.id}-1`, delivery_status: "confirmed", fee: 700, dasher_name: "Dee" } });
    await bookDriver(org.id, o.id);
    expect(calls).toEqual([`doordash GET ${o.id}-1`]);
    expect(await deliveryOf(o.id)).toMatchObject({ status: "to_store", driverName: "Dee" });
  });

  it("books again with a new reference after the courier cancels", async () => {
    await db.update(schema.locations).set({ delivery: { ...settings, courier: "uber" } }).where(eq(schema.locations.id, loc.id));
    const o = await paidOrder();
    await bookDriver(org.id, o.id);
    uber = () => ({ body: { id: "del_1", status: "canceled" } });
    await db.update(schema.deliveries).set({ checkedAt: null }).where(eq(schema.deliveries.orderId, o.id));
    await syncDeliveries({ orgId: org.id });
    expect(await deliveryOf(o.id)).toMatchObject({ status: "cancelled", error: "Uber cancelled the delivery" });
    let key: unknown;
    uber = (r) => {
      key = r.body.idempotency_key ?? key;
      return uberOk(r);
    };
    expect(await bookDriver(org.id, o.id)).toMatch(/^Uber is sending/);
    expect(key).toBe(`${o.id}-2`);
  });

  it("completes the order when the courier delivers it, and checks at most every 45 seconds", async () => {
    await db.update(schema.locations).set({ delivery: { ...settings, courier: "uber" } }).where(eq(schema.locations.id, loc.id));
    const o = await paidOrder();
    await bookDriver(org.id, o.id);
    calls.length = 0;
    await syncDeliveries({ orgId: org.id });
    expect(calls).toEqual([]);
    uber = () => ({ body: { id: "del_1", status: "delivered" } });
    await db.update(schema.deliveries).set({ checkedAt: null }).where(eq(schema.deliveries.orderId, o.id));
    await syncDeliveries({ orgId: org.id, orderId: o.id });
    expect((await deliveryOf(o.id)).status).toBe("delivered");
    expect((await orderOf(o.id)).status).toBe("completed");
  });

  it("calls the driver off, and says so when it's too late", async () => {
    await db.update(schema.locations).set({ delivery: { ...settings, courier: "uber" } }).where(eq(schema.locations.id, loc.id));
    const a = await paidOrder();
    expect(await cancelDriver(org.id, a.id)).toBeNull();
    await bookDriver(org.id, a.id);
    expect(await cancelDriver(org.id, a.id)).toMatch(/called off/);
    const b = await paidOrder();
    await bookDriver(org.id, b.id);
    uber = () => ({ status: 409, body: { message: "too late" } });
    expect(await cancelDriver(org.id, b.id)).toMatch(/couldn't call the driver off/);
  });

  it("never uses another location's account", async () => {
    const [other] = await db.insert(schema.locations).values({ orgId: org.id, name: "Two", slug: "two", phone: "6045551235", delivery: settings }).returning();
    await expect(customerQuote(org, other, HOME, 2400)).rejects.toThrow(/can't get a driver/);
    const o = await order({ locationId: other.id });
    await markOrderPaid(o.id, "pi_1");
    expect(await bookDriver(org.id, o.id)).toMatch(/Connect Uber or DoorDash for this location/);
    expect(calls).toEqual([]);
    // Once it has its own, only that one is asked, for booking and for news.
    await db.insert(schema.courierConnections).values({ orgId: org.id, locationId: other.id, courier: "uber", keys: sealKeys({ customerId: "two", clientId: "i2", clientSecret: "s2" }) });
    const asked = new Set<string>();
    uber = (r) => {
      asked.add(r.path.split("/")[3]);
      return uberOk(r);
    };
    expect(await bookDriver(org.id, o.id)).toMatch(/^Uber is sending/);
    await db.update(schema.deliveries).set({ checkedAt: null }).where(eq(schema.deliveries.orderId, o.id));
    await syncDeliveries({ orgId: org.id });
    expect((await deliveryOf(o.id)).status).toBe("picked_up");
    expect([...asked]).toEqual(["two"]);
  });

  it("another business can't touch the delivery", async () => {
    const o = await paidOrder();
    expect(await bookDriver(randomUUID(), o.id)).toBeNull();
    expect((await deliveryOf(o.id)).status).toBe("waiting");
  });
});

describe("keys", () => {
  it("are stored encrypted", () => {
    const sealed = sealKeys({ customerId: "c", clientId: "i", clientSecret: "topsecret" });
    expect(sealed).not.toContain("topsecret");
    expect(openKeys(sealed).clientSecret).toBe("topsecret");
    expect(() => openKeys(sealed.slice(0, -4) + "AAAA")).toThrow(/Enter them again/);
  });
  it("are checked before saving", async () => {
    const a = { courier: "doordash" as const, keys: { developerId: "d", keyId: "k", signingSecret: "c2VjcmV0" } };
    await expect(checkKeys(a)).resolves.toBeUndefined(); // 404 for an unknown delivery
    doordash = () => ({ status: 401, body: { message: "bad signature" } });
    await expect(checkKeys(a)).rejects.toThrow(/bad signature/);
  });
  it("make a DoorDash token with their version header", () => {
    const [h, p] = doorDashJwt({ developerId: "dev", keyId: "key", signingSecret: "c2VjcmV0" }, 1000).split(".").map((x) => Buffer.from(x, "base64url").toString());
    expect(JSON.parse(h)).toEqual({ alg: "HS256", typ: "JWT", "dd-ver": "DD-JWT-V1" });
    expect(JSON.parse(p)).toEqual({ aud: "doordash", iss: "dev", kid: "key", exp: 1300, iat: 1000 });
  });
});

describe("menu choices, hours and addresses", () => {
  it("reads and writes choices", () => {
    const text = "Size (pick one): Small, Large +4.00\nExtras: Cheese +1.50, Bacon +2.00";
    const o = parseOptions(text);
    expect(formatOptions(o)).toBe(text);
    expect(priceChoices(o, [{ group: "Extras", choice: "Cheese" }, { group: "Size", choice: "Large" }])).toEqual({ extraCents: 550, label: "Large, Cheese" });
    expect(() => priceChoices(o, [{ group: "Size", choice: "Huge" }, { group: "Size", choice: "Large" }])).toThrow();
    expect(() => parseOptions("Size Small, Large")).toThrow(/should look like/);
    expect(() => parseOptions("Extras: Cheese +abc")).toThrow(/price/);
  });
  it("knows when a store is open, past midnight too", () => {
    const rows = Array.from({ length: 7 }, () => ({ open: "", close: "" }));
    expect(cleanHours(rows)).toBeNull();
    rows[5] = { open: "17:00", close: "02:00" }; // Friday night
    const h = cleanHours(rows);
    const at = (utc: string) => isOpen(h, "America/Los_Angeles", new Date(utc));
    expect(at("2026-12-19T01:30:00Z")).toBe(true); // Fri 5:30 PM
    expect(at("2026-12-19T09:30:00Z")).toBe(true); // Sat 1:30 AM
    expect(at("2026-12-19T10:30:00Z")).toBe(false); // Sat 2:30 AM
    expect(at("2026-12-18T09:30:00Z")).toBe(false); // Fri 1:30 AM
    expect(() => cleanHours([{ open: "10:00", close: "" }])).toThrow(/Sunday needs both/);
  });
  it("says when a closed store opens next", () => {
    const rows = Array.from({ length: 7 }, () => ({ open: "", close: "" }));
    rows[5] = { open: "17:00", close: "02:00" }; // Friday night only
    const next = (utc: string) => nextOpening(cleanHours(rows)!, "America/Los_Angeles", new Date(utc));
    expect(next("2026-12-18T20:00:00Z")).toBe("today at 5:00 PM"); // Fri noon
    expect(next("2026-12-17T20:00:00Z")).toBe("tomorrow at 5:00 PM"); // Thu
    expect(next("2026-12-19T10:30:00Z")).toBe("Friday at 5:00 PM"); // Sat 2:30 AM
    rows[5] = { open: "09:00", close: "12:00" };
    expect(next("2026-12-18T21:00:00Z")).toBe("next Friday at 9:00 AM"); // Fri 1 PM, already closed
  });
  it("tidies addresses", () => {
    expect(HOME).toMatchObject({ region: "BC", postalCode: "V6K 1A1" });
    expect(() => cleanAddress({ ...HOME, unit: "", postalCode: "98101" })).toThrow(/postal code/);
  });
});
