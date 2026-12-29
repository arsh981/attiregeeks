import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createHmac, randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import type Stripe from "stripe";
import { db, schema } from "@/db";
import { sendMessage, setTransportForTests, unsubscribeCustomer, unsubscribeToken, verifyUnsubscribeToken, deliver } from "@/server/messaging";
import { upsertCustomer } from "@/server/customers";
import { markOrderPaid, placeOrder, setOrderStatus } from "@/server/orders";
import { getOrders } from "@/server/queries";
import { handleStripeEvent, platformFee } from "@/server/payments";
import type { AuthContext } from "@/lib/auth";

let org: typeof schema.organizations.$inferSelect;
let loc: typeof schema.locations.$inferSelect;
let item: typeof schema.menuItems.$inferSelect;
const sent: { kind: string; to: string; body: string; headers?: Record<string, string>; from?: string }[] = [];

beforeEach(async () => {
  sent.length = 0;
  setTransportForTests({
    email: async (m) => {
      sent.push({ kind: "email", to: m.to, body: m.text, headers: m.headers, from: m.from });
      return { ok: true, providerId: "re_123" };
    },
    sms: async (m) => {
      if (m.to === "+15550000000") return { ok: false, error: "Invalid number" };
      sent.push({ kind: "sms", to: m.to, body: m.body });
      return { ok: true, providerId: "SM123" };
    },
  });
  [org] = await db.insert(schema.organizations).values({ name: "Test Cafe", slug: `t-${randomUUID()}` }).returning();
  [loc] = await db.insert(schema.locations).values({ orgId: org.id, name: "A", slug: "a" }).returning();
  [item] = await db.insert(schema.menuItems).values({ orgId: org.id, name: "Latte", priceCents: 500 }).returning();
});
afterEach(() => setTransportForTests(null));

const msgsFor = (customerId: string) => db.select().from(schema.messages).where(eq(schema.messages.customerId, customerId));
const cust = async (id: string) => (await db.select().from(schema.customers).where(eq(schema.customers.id, id)))[0];

describe("email and SMS delivery", () => {
  it("sends email with unsubscribe link + one-click header and records the provider id", async () => {
    const c = await upsertCustomer(db, org.id, { email: "a@x.test", name: "Ann" });
    expect(await sendMessage({ orgId: org.id, customerId: c.id, channel: "email", to: "a@x.test", subject: "Hi", body: "Hello" })).toBe(true);
    expect(sent[0].from).toMatch(/^Test Cafe </);
    expect(sent[0].body).toContain(`/u/${c.id}?t=`);
    expect(sent[0].headers?.["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click");
    const [m] = await msgsFor(c.id);
    expect(m.status).toBe("sent");
    expect(m.providerId).toBe("re_123");
  });

  it("adds the business name and STOP line to texts, and records failures", async () => {
    const c = await upsertCustomer(db, org.id, { phone: "6045550101" });
    await sendMessage({ orgId: org.id, customerId: c.id, channel: "sms", to: "+16045550101", body: "Hi!" });
    expect(sent[0].body).toBe("Test Cafe: Hi! Reply STOP to opt out.");
    const bad = await upsertCustomer(db, org.id, { phone: "+15550000000" });
    await sendMessage({ orgId: org.id, customerId: bad.id, channel: "sms", to: "+15550000000", body: "Hi" });
    const [m] = await msgsFor(bad.id);
    expect(m.status).toBe("failed");
    expect(m.error).toBe("Invalid number");
  });

  it("leaves messages queued when no provider is set up, and retry sends them", async () => {
    setTransportForTests({});
    const c = await upsertCustomer(db, org.id, { email: "q@x.test" });
    await sendMessage({ orgId: org.id, customerId: c.id, channel: "email", to: "q@x.test", body: "Hello" });
    let [m] = await msgsFor(c.id);
    expect(m.status).toBe("queued");
    expect(m.error).toMatch(/not set up/);
    setTransportForTests({ email: async () => ({ ok: true, providerId: "re_9" }) });
    await deliver(m.id);
    [m] = await msgsFor(c.id);
    expect(m.status).toBe("sent");
  });

  it("never messages someone who unsubscribed; staff can't re-subscribe them, the customer can", async () => {
    const c = await upsertCustomer(db, org.id, { email: "u@x.test", marketingOptIn: true });
    expect(verifyUnsubscribeToken(c.id, unsubscribeToken(c.id))).toBe(true);
    expect(verifyUnsubscribeToken(c.id, "nope")).toBe(false);
    expect(verifyUnsubscribeToken(randomUUID(), unsubscribeToken(c.id))).toBe(false);
    // The repo is public, so links must never be signed with the built-in dev value.
    const guess = createHmac("sha256", "dev-unsubscribe-secret").update(`unsub:${c.id}`).digest("base64url").slice(0, 32);
    expect(verifyUnsubscribeToken(c.id, guess)).toBe(false);
    await unsubscribeCustomer(c.id);
    expect(await sendMessage({ orgId: org.id, customerId: c.id, channel: "email", to: "u@x.test", body: "x" })).toBe(false);
    expect(sent).toHaveLength(0);

    await upsertCustomer(db, org.id, { email: "u@x.test", marketingOptIn: true }); // staff tick
    expect((await cust(c.id)).marketingOptIn).toBe(false);
    await upsertCustomer(db, org.id, { email: "u@x.test", marketingOptIn: true, selfOptIn: true }); // customer at checkout
    const after = await cust(c.id);
    expect(after.marketingOptIn).toBe(true);
    expect(after.unsubscribedAt).toBeNull();
  });
});

const fakeEvent = (type: string, object: Record<string, unknown>, account = "acct_store") => ({ type, account, data: { object } }) as unknown as Stripe.Event;
const auth = () => ({ org, role: "owner", locationScope: null, user: { id: "x", name: "x", email: "x" } }) as AuthContext;

describe("online card payments", () => {
  const cardOrder = (redeemReward = false, quantity = 2) =>
    placeOrder({
      orgId: org.id,
      locationId: loc.id,
      channel: "online",
      items: [{ menuItemId: item.id, quantity }],
      customer: { phone: "6045550199", name: "Pat" },
      paymentMethod: "card",
      redeemReward,
    });

  it("holds points and hides the order from staff until Stripe says it's paid", async () => {
    const order = await cardOrder();
    expect(order.paymentStatus).toBe("pending");
    expect((await cust(order.customerId!)).pointsBalance).toBe(0);
    expect((await getOrders(auth(), { active: true })).map((o) => o.order.id)).not.toContain(order.id);

    await db.update(schema.orders).set({ stripeCheckoutSessionId: "cs_1", stripeAccountId: "acct_store" }).where(eq(schema.orders.id, order.id));
    // Another store's Stripe account can't mark this order paid.
    await handleStripeEvent(fakeEvent("checkout.session.completed", { id: "cs_x", payment_status: "paid", payment_intent: "pi_x", metadata: { orderId: order.id } }, "acct_other"));
    expect((await db.select().from(schema.orders).where(eq(schema.orders.id, order.id)))[0].paymentStatus).toBe("pending");
    await handleStripeEvent(fakeEvent("checkout.session.completed", { id: "cs_1", payment_status: "paid", payment_intent: "pi_1", metadata: { orderId: order.id } }));
    await handleStripeEvent(fakeEvent("checkout.session.completed", { id: "cs_1", payment_status: "paid", payment_intent: "pi_1", metadata: { orderId: order.id } }));
    const c = await cust(order.customerId!);
    expect(c.pointsBalance).toBe(100); // awarded once, not twice
    expect(c.visitCount).toBe(1);
    expect((await getOrders(auth(), { active: true })).map((o) => o.order.id)).toContain(order.id);
    const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, order.id));
    expect(o.paymentStatus).toBe("paid");
    expect(o.stripePaymentIntentId).toBe("pi_1");
  });

  it("releases an unpaid order when checkout expires and gives back the reward", async () => {
    const c = await upsertCustomer(db, org.id, { phone: "6045550199" });
    await db.update(schema.customers).set({ pointsBalance: 1000 }).where(eq(schema.customers.id, c.id));
    const order = await cardOrder(true, 3); // $15 - $10 reward = $5 to pay
    expect(order.paymentStatus).toBe("pending");
    expect((await cust(c.id)).pointsBalance).toBe(0); // reward held right away
    await db.update(schema.orders).set({ stripeCheckoutSessionId: "cs_live", stripeAccountId: "acct_store" }).where(eq(schema.orders.id, order.id));

    await handleStripeEvent(fakeEvent("checkout.session.expired", { id: "cs_old", metadata: { orderId: order.id } }));
    expect((await cust(c.id)).pointsBalance).toBe(0); // stale session ignored

    await handleStripeEvent(fakeEvent("checkout.session.expired", { id: "cs_live", metadata: { orderId: order.id } }));
    const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, order.id));
    expect(o.status).toBe("cancelled");
    expect(o.paymentStatus).toBe("failed");
    expect((await cust(c.id)).pointsBalance).toBe(1000); // reward back, nothing earned to take away
    expect(await markOrderPaid(order.id, "pi_late")).toBeNull();
  });

  it("cancelling a paid order takes back earned points", async () => {
    const order = await cardOrder();
    await markOrderPaid(order.id, "pi_2");
    await db.update(schema.orders).set({ stripePaymentIntentId: null }).where(eq(schema.orders.id, order.id)); // skip the real refund call
    await setOrderStatus(org.id, order.id, "cancelled");
    expect((await cust(order.customerId!)).pointsBalance).toBe(0);
  });

  it("a reward that covers the whole order needs no payment", async () => {
    await db.update(schema.menuItems).set({ priceCents: 300 }).where(eq(schema.menuItems.id, item.id));
    const c = await upsertCustomer(db, org.id, { phone: "6045550199" });
    await db.update(schema.customers).set({ pointsBalance: 1000 }).where(eq(schema.customers.id, c.id));
    const order = await cardOrder(true);
    expect(order.totalCents).toBe(0);
    expect(order.paymentStatus).toBe("paid");
  });

  it("computes the optional platform fee", () => {
    process.env.PLATFORM_FEE_BPS = "150";
    expect(platformFee(2000)).toBe(30);
    process.env.PLATFORM_FEE_BPS = "0";
    expect(platformFee(2000)).toBe(0);
  });
});
