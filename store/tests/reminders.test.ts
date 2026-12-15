import { beforeEach, describe, expect, it, vi } from "vitest";
import type Stripe from "stripe";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { resetDb, seedCatalog } from "./helpers";

const sent: { to: string | string[]; subject: string; text: string; unsubscribeUrl?: string }[] = [];
vi.mock("@/server/email", () => ({ sendEmail: async (e: (typeof sent)[number]) => (sent.push(e), true) }));

const { remindExpiredCheckout, sendReminders, unsubscribe, unsubscribeUrl, saveCart, recordProductView } = await import("@/server/reminders");

const HOUR = 3_600_000;

async function pendingOrder(email = "shopper@test.com") {
  const [o] = await db
    .insert(schema.orders)
    .values({ token: crypto.randomUUID(), email, shippingCountry: "CA", currency: "cad", subtotalCents: 3499, totalCents: 3499, paymentStatus: "expired" })
    .returning();
  await db.insert(schema.orderItems).values({ orderNumber: o.number, fulfillment: "printful", productTitle: "Faith Tee", variantTitle: "M", quantity: 1, unitPriceCents: 3499 });
  return o;
}

const session = (orderNumber: number, consent: "opt_in" | "opt_out" | null, email = "shopper@test.com") =>
  ({
    metadata: { orderNumber: String(orderNumber) },
    customer_details: { email },
    consent: consent ? { promotions: consent } : null,
    after_expiration: { recovery: { url: "https://buy.stripe.com/r/abc", expires_at: 0, enabled: true, allow_promotion_codes: false } },
  }) as unknown as Stripe.Checkout.Session;

beforeEach(async () => {
  await resetDb();
  sent.length = 0;
});

describe("left-at-checkout reminder", () => {
  it("emails the recovery link once when the shopper agreed", async () => {
    const o = await pendingOrder();
    expect(await remindExpiredCheckout(session(o.number, "opt_in"))).toBe("sent");
    expect(sent).toHaveLength(1);
    expect(sent[0].text).toContain("Finish checkout: https://buy.stripe.com/r/abc");
    expect(sent[0].text).toContain("1 × Faith Tee (M)");
    expect(sent[0].unsubscribeUrl).toContain("/unsubscribe?e=shopper%40test.com");
    expect(await remindExpiredCheckout(session(o.number, "opt_in"))).toBe("not needed");
    expect(sent).toHaveLength(1);
  });
  it("counts the cart page's reminder box as consent", async () => {
    const o = await pendingOrder();
    const s = session(o.number, null);
    s.metadata = { ...s.metadata, remindMe: "yes" };
    expect(await remindExpiredCheckout(s)).toBe("sent");
  });
  it("doesn't email without consent, unless they're on the newsletter", async () => {
    const o = await pendingOrder();
    expect(await remindExpiredCheckout(session(o.number, null))).toBe("no consent");
    await db.insert(schema.subscribers).values({ email: "shopper@test.com" });
    expect(await remindExpiredCheckout(session(o.number, null))).toBe("sent");
  });
  it("respects unsubscribe and later purchases", async () => {
    const o = await pendingOrder();
    const url = new URL(await unsubscribeUrl("Shopper@Test.com"));
    expect(await unsubscribe(url.searchParams.get("e")!, "bad")).toBe(false);
    expect(await unsubscribe(url.searchParams.get("e")!, url.searchParams.get("t")!)).toBe(true);
    expect(await remindExpiredCheckout(session(o.number, "opt_in"))).toBe("opted out");
    await db.delete(schema.emailOptOuts);
    await db.insert(schema.orders).values({ token: "x", email: "SHOPPER@test.com", shippingCountry: "CA", currency: "cad", subtotalCents: 1, totalCents: 1, paymentStatus: "paid" });
    expect(await remindExpiredCheckout(session(o.number, "opt_in"))).toBe("bought since");
  });
});

describe("signed-in reminders", () => {
  async function customer(optIn: boolean) {
    const [c] = await db.insert(schema.customers).values({ email: "fan@test.com", name: "Sam", marketingOptIn: optIn }).returning();
    return c;
  }
  const item = { variantId: "v1", quantity: 2, title: "Faith Tee", variantTitle: "M", priceCents: 3499, imageUrl: null, handle: "faith-tee" };

  it("sends one cart reminder after two hours, only with opt-in", async () => {
    const c = await customer(false);
    await saveCart(c.id, [item]);
    const later = new Date(Date.now() + 3 * HOUR);
    expect(await sendReminders(later)).toEqual({ carts: 0, browse: 0 });
    await db.update(schema.customers).set({ marketingOptIn: true }).where(eq(schema.customers.id, c.id));
    expect(await sendReminders(new Date(Date.now() + HOUR))).toEqual({ carts: 0, browse: 0 }); // too soon
    expect(await sendReminders(later)).toEqual({ carts: 1, browse: 0 });
    expect(sent[0].subject).toBe("Your cart is waiting");
    expect(sent[0].text).toContain("2 × Faith Tee (M)");
    expect(sent[0].text).toContain("Subtotal: ");
    expect(await sendReminders(new Date(later.getTime() + HOUR))).toEqual({ carts: 0, browse: 0 });
  });

  it("sends a viewed-products reminder at most weekly", async () => {
    const { tee } = await seedCatalog();
    const c = await customer(true);
    await recordProductView(c.id, tee.id);
    const later = new Date(Date.now() + 3 * HOUR);
    expect(await sendReminders(later)).toEqual({ carts: 0, browse: 1 });
    expect(sent[0].subject).toBe("Still thinking it over?");
    expect(sent[0].text).toContain("Faith Tee: http");
    await recordProductView(c.id, tee.id);
    expect(await sendReminders(new Date(Date.now() + 5 * HOUR))).toEqual({ carts: 0, browse: 0 });
  });
});
