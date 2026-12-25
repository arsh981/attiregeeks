import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type Stripe from "stripe";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { cartDiscountCents, normalizeCode } from "@/lib/discount";
import { buildPrintfulOrder } from "@/server/printful";
import { checkCode, claimOffer, DAILY_EMAIL_CAP, DiscountError } from "@/server/discounts";
import { createCode, deleteCode, listCodes, offerStats, setCodeActive } from "@/server/discount-admin";
import { DEFAULT_THEME, saveTheme } from "@/server/theme";
import { resetDb, seedCatalog } from "./helpers";

const created: Stripe.Checkout.SessionCreateParams[] = [];
vi.mock("@/server/stripe", () => ({
  stripe: () => ({
    checkout: { sessions: { create: async (p: Stripe.Checkout.SessionCreateParams) => (created.push(p), { id: `cs_${created.length}`, url: "https://checkout.stripe.test/pay" }) } },
  }),
}));

const sent: { to: string; subject: string; text: string; unsubscribeUrl?: string }[] = [];
let emailWorks = true;
vi.mock("@/server/email", () => ({ sendEmail: async (e: (typeof sent)[number]) => (emailWorks && sent.push(e), emailWorks) }));

const claim = (email: string, now?: Date) => claimOffer({ email, brand: "attire", now });
const codeFor = async (email: string) => (await db.query.discountCodes.findFirst({ where: eq(schema.discountCodes.email, email) }))!.code;
const order = (over: Partial<typeof schema.orders.$inferInsert>) =>
  db.insert(schema.orders).values({ token: crypto.randomUUID(), shippingCountry: "CA", currency: "cad", subtotalCents: 1000, totalCents: 1000, paymentStatus: "paid", ...over });

beforeEach(async () => {
  await resetDb();
  created.length = 0;
  sent.length = 0;
  emailWorks = true;
  vi.stubEnv("SHIPPING_RATES", "flat");
});
afterEach(() => vi.unstubAllEnvs());

describe("new visitor offer", () => {
  it("emails one personal code per address and adds them to the list", async () => {
    expect(await claim("New@Shopper.test")).toEqual({ emailed: true });
    const code = await codeFor("new@shopper.test");
    expect(code).toMatch(/^WELCOME-[2-9A-Z]{8}$/);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ to: "new@shopper.test", subject: "Your 10% off is here" });
    expect(sent[0].text).toContain(`https://shop.test/collections/all?discount=${code}`);
    expect(sent[0].unsubscribeUrl).toContain("/unsubscribe?");
    expect(await db.select().from(schema.subscribers)).toMatchObject([{ email: "new@shopper.test", source: "new-visitor" }]);

    // Pressing again straight away sends nothing; later it sends the same code again.
    await claim("new@shopper.test");
    expect(sent).toHaveLength(1);
    await claim("new@shopper.test", new Date(Date.now() + 10 * 60_000));
    expect(sent).toHaveLength(2);
    expect(sent[1].text).toContain(code);
  });

  it("shows the code on screen when the email can't be sent or the daily cap is reached", async () => {
    emailWorks = false;
    expect(await claim("a@x.test")).toEqual({ emailed: false, code: await codeFor("a@x.test"), percent: 10 });
    emailWorks = true;
    await db.batch([
      db.insert(schema.discountCodes).values({ code: "C0", email: "0@y.test", percent: 10, emailedAt: new Date() }),
      ...Array.from({ length: DAILY_EMAIL_CAP - 1 }, (_, i) => db.insert(schema.discountCodes).values({ code: `C${i + 1}`, email: `${i + 1}@y.test`, percent: 10, emailedAt: new Date() })),
    ]);
    expect(await claim("b@x.test")).toMatchObject({ emailed: false });
    expect(sent).toHaveLength(0);
  });

  it("tells an existing customer by email only, without a code", async () => {
    await order({ email: "Old@Shopper.test" });
    expect(await claim("old@shopper.test")).toEqual({ emailed: true });
    expect(sent[0].text).not.toContain("WELCOME-");
    await expect(checkCode(await codeFor("old@shopper.test"))).rejects.toThrow(/first order/);
  });

  it("stops new codes when turned off, but codes already sent keep working at their percent", async () => {
    await claim("a@x.test");
    await saveTheme({ ...DEFAULT_THEME, offer: { show: false, percent: 25 } });
    await expect(claim("b@x.test")).rejects.toBeInstanceOf(DiscountError);
    expect(await checkCode(await codeFor("a@x.test"))).toMatchObject({ percent: 10 });
  });
});

describe("using a code", () => {
  const checkout = async (variantId: string, quantity: number, discountCode?: string, customer?: { id: string; email: string; name: null; stripeCustomerId: string }) => {
    const { startCheckout } = await import("@/server/checkout");
    return startCheckout({ lines: [{ variantId, quantity }], country: "CA", state: "ON", brand: "attire", brands: ["attire"], origin: "https://a.test", discountCode, customer });
  };

  it("takes the percent off items, not shipping, and Stripe charges what the order says", async () => {
    const c = await seedCatalog();
    await claim("a@x.test");
    const code = await codeFor("a@x.test");
    await checkout(c.m.id, 2, ` ${code.toLowerCase()} `);
    const line = created[0].line_items![0];
    expect(line.price_data!.unit_amount).toBe(3149); // 34.99 less 3.50
    expect(line.price_data!.product_data!.description).toBe("M · 10% off");
    expect(created[0].shipping_options![0].shipping_rate_data!.fixed_amount!.amount).toBe(1129);
    const [o] = await db.select().from(schema.orders);
    expect(o).toMatchObject({ subtotalCents: 6998, discountCents: 700, discountPercent: 10, discountCode: code, totalCents: 6298 });
    expect(line.price_data!.unit_amount! * 2).toBe(o.totalCents);
  });

  it("leaves prices alone without a code", async () => {
    const c = await seedCatalog();
    await checkout(c.m.id, 1);
    expect(created[0].line_items![0].price_data).toMatchObject({ unit_amount: 3499, product_data: { description: "M" } });
    expect((await db.select().from(schema.orders))[0]).toMatchObject({ discountCode: null, discountCents: 0, totalCents: 3499 });
  });

  it("works once: an unpaid checkout doesn't use it up, a paid or refunded order does", async () => {
    await claim("a@x.test");
    const code = await codeFor("a@x.test");
    await order({ paymentStatus: "expired", discountCode: code });
    await order({ paymentStatus: "pending", discountCode: code });
    expect(await checkCode(code)).toEqual({ code, percent: 10, minCents: 0 });
    await order({ paymentStatus: "refunded", discountCode: code, email: "someone@else.test" });
    await expect(checkCode(code)).rejects.toThrow(/already been used/);
  });

  it("refuses wrong codes and signed-in customers who have ordered, before making an order", async () => {
    const c = await seedCatalog();
    await claim("a@x.test");
    const code = await codeFor("a@x.test");
    await expect(checkCode("WELCOME-NOPE")).rejects.toThrow(/isn't right/);
    await expect(checkCode("")).rejects.toThrow(/isn't right/);
    await order({ email: "x@x.test", customerId: "cust1" });
    await expect(checkout(c.m.id, 1, code, { id: "cust1", email: "new@x.test", name: null, stripeCustomerId: "cus_1" })).rejects.toBeInstanceOf(DiscountError);
    expect(created).toHaveLength(0);
    expect(await db.select().from(schema.orders)).toHaveLength(1);
  });

  it("tells Printful about the discount for the packing slip", () => {
    const base = { externalId: "AG-1", address: { name: "A", line1: "1", city: "T", postalCode: "M", country: "CA" }, currency: "cad", items: [], shippingCents: 500 };
    expect(buildPrintfulOrder({ ...base, discountCents: 700 }).retail_costs).toEqual({ currency: "CAD", discount: "7.00", shipping: "5.00" });
    expect(buildPrintfulOrder(base).retail_costs).toEqual({ currency: "CAD", shipping: "5.00" });
  });

  it("adds up per item and forgives how codes are typed", () => {
    expect(cartDiscountCents([{ priceCents: 3499, quantity: 2 }, { priceCents: 995, quantity: 1 }], 10)).toBe(800);
    expect(normalizeCode(" welcome  ab2 ")).toBe("WELCOME-AB2");
  });
});

describe("the owner's own codes", () => {
  const make = (over: Partial<Parameters<typeof createCode>[0]> = {}) => createCode({ code: "summer 20", percent: "20", minimum: "", maxUses: "", lastDay: "", ...over });

  it("can be used again and again, by past customers too, until turned off", async () => {
    await make();
    await order({ email: "old@x.test", customerId: "c1", discountCode: "SUMMER-20", discountCents: 200 });
    expect(await checkCode("Summer-20", { id: "c1", email: "old@x.test" })).toEqual({ code: "SUMMER-20", percent: 20, minCents: 0 });
    expect(await listCodes()).toMatchObject([{ code: "SUMMER-20", uses: 1, offCents: 200, active: true }]);
    await setCodeActive("SUMMER-20", false);
    await expect(checkCode("SUMMER-20")).rejects.toThrow(/ended/);
    await deleteCode("SUMMER-20");
    expect(await listCodes()).toEqual([]);
  });

  it("stops at its limit of paid orders", async () => {
    await make({ maxUses: "2" });
    await order({ discountCode: "SUMMER-20" });
    await order({ discountCode: "SUMMER-20", paymentStatus: "expired" });
    await expect(checkCode("SUMMER-20")).resolves.toBeTruthy();
    await order({ discountCode: "SUMMER-20" });
    await expect(checkCode("SUMMER-20")).rejects.toThrow(/used up/);
  });

  it("works through its whole last day in the owner's time zone", async () => {
    const row = await createCode({ code: "XMAS", percent: "15", minimum: "", maxUses: "", lastDay: "2026-12-31" }, new Date("2026-12-25T00:00:00Z"));
    expect(row.endsAt?.toISOString()).toBe("2027-01-01T07:00:00.000Z"); // midnight in Vancouver (UTC-7 all year since 2026)
    await db.update(schema.discountCodes).set({ endsAt: new Date(Date.now() - 1000) });
    await expect(checkCode("XMAS")).rejects.toThrow(/ended/);
  });

  it("needs the minimum spend at checkout", async () => {
    const c = await seedCatalog();
    await make({ minimum: "50" });
    const { startCheckout } = await import("@/server/checkout");
    const go = (quantity: number) => startCheckout({ lines: [{ variantId: c.m.id, quantity }], country: "CA", state: "ON", brand: "attire", brands: ["attire"], origin: "https://a.test", discountCode: "SUMMER-20" });
    await expect(go(1)).rejects.toThrow(/\$50\.00 or more/);
    await go(2);
    expect(created[0].line_items![0].price_data!.unit_amount).toBe(2799);
  });

  it("refuses bad input and repeats, and can't touch visitors' personal codes", async () => {
    await make();
    await expect(make({ code: "SUMMER-20" })).rejects.toThrow(/already exists/);
    for (const [bad, why] of [[{ code: "a!" }, /3 to 30/], [{ percent: "" }, /1 to 90/], [{ percent: "95" }, /1 to 90/], [{ percent: "10.5" }, /whole number/], [{ maxUses: "0" }, /at least once/], [{ lastDay: "2020-01-01" }, /past/]] as const) {
      await expect(make({ ...{ code: "NEW1" }, ...bad })).rejects.toThrow(why);
    }
    await claim("a@x.test");
    const code = await codeFor("a@x.test");
    await setCodeActive(code, false);
    await deleteCode(code);
    expect(await checkCode(code)).toMatchObject({ percent: 10 });
    expect(await listCodes()).toHaveLength(1);
    expect(await offerStats()).toEqual({ given: 1, used: 0 });
  });
});
