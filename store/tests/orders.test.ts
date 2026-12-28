import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type Stripe from "stripe";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { resetDb, seedCatalog } from "./helpers";

// Fake Stripe: remember the Checkout Session we were asked to create.
const created: Stripe.Checkout.SessionCreateParams[] = [];
vi.mock("@/server/stripe", () => ({
  stripe: () => ({
    checkout: {
      sessions: {
        create: async (params: Stripe.Checkout.SessionCreateParams) => {
          created.push(params);
          return { id: `cs_test_${created.length}`, url: "https://checkout.stripe.test/pay" };
        },
      },
    },
  }),
}));

// Fake email: record what would be sent.
const sent: { to: string | string[]; subject: string; text: string }[] = [];
vi.mock("@/server/email", () => ({ sendEmail: async (e: (typeof sent)[number]) => (sent.push(e), true) }));

// Fake Printful API.
type Call = { method: string; path: string; body?: unknown };
let printfulCalls: Call[] = [];
let printfulOrders = new Map<string, { id: number; external_id: string; status: string; shipments: unknown[] }>();
let failCreate: string | null = null;
let refuseSlip = false;
let refuseLabel = false;
function fakePrintful() {
  vi.stubGlobal("fetch", async (url: string, init: RequestInit = {}) => {
    const u = new URL(url);
    const path = u.pathname + u.search;
    const body = init.body ? JSON.parse(String(init.body)) : undefined;
    printfulCalls.push({ method: init.method ?? "GET", path, body });
    const json = (status: number, result: unknown) => new Response(JSON.stringify(status < 300 ? { code: status, result } : { code: status, error: { message: result } }), { status });
    if (u.pathname === "/shipping/rates") {
      return json(200, [
        { id: "STANDARD", name: "Flat Rate (Estimated delivery: 5-8 business days)", rate: "8.49", currency: "CAD", minDeliveryDays: 5, maxDeliveryDays: 8 },
        { id: "EXPRESS", name: "Express", rate: "24.00", currency: "CAD", minDeliveryDays: 2, maxDeliveryDays: 3 },
      ]);
    }
    if (u.pathname === "/orders" && init.method === "POST") {
      if (refuseSlip && body.packing_slip) return json(400, "Bad request");
      if (refuseLabel && body.items.some((i: { files: { type?: string }[] }) => i.files.some((f) => f.type === "label_inside"))) return json(400, "Unsupported file type: label_inside");
      if (failCreate) return json(400, failCreate);
      const o = { id: 77000 + printfulOrders.size, external_id: body.external_id, status: "pending", shipments: [] };
      printfulOrders.set(body.external_id, o);
      return json(200, o);
    }
    const m = /^\/orders\/@(.+)$/.exec(decodeURIComponent(u.pathname));
    if (m) {
      const o = printfulOrders.get(m[1]);
      return o ? json(200, o) : json(404, "Not found");
    }
    return json(404, "Unknown");
  });
}

const session = (orderNumber: number, over: Partial<Stripe.Checkout.Session> = {}) =>
  ({
    id: "cs_test_1",
    payment_status: "paid",
    amount_total: 3499 * 2 + 4500 + 849 + 1000,
    currency: "cad",
    payment_intent: "pi_123",
    metadata: { orderNumber: String(orderNumber) },
    customer_details: { email: "buyer@x.test", phone: "+14165550100", name: "Buyer" },
    collected_information: {
      shipping_details: {
        name: "Buyer Person",
        address: { line1: "1 King St W", line2: null, city: "Toronto", state: "ON", postal_code: "M5H 1A1", country: "CA" },
      },
    },
    shipping_cost: { amount_total: 849 + 1000 },
    presentment_details: { presentment_amount: 8000, presentment_currency: "usd" },
    ...over,
  }) as unknown as Stripe.Checkout.Session;

beforeEach(async () => {
  await resetDb();
  created.length = 0;
  sent.length = 0;
  printfulCalls = [];
  printfulOrders = new Map();
  failCreate = null;
  process.env.PRINTFUL_API_TOKEN = "pf_test";
  process.env.ORDER_ALERT_EMAILS = "arsh@x.test";
  process.env.MANUAL_SHIPPING_RATES = '{"CA":1000,"*":2500}';
  fakePrintful();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  delete process.env.PRINTFUL_API_TOKEN;
});

async function checkout(lines: { variantId: string; quantity: number }[]) {
  const { startCheckout } = await import("@/server/checkout");
  return startCheckout({ lines, country: "ca", state: "on", brand: "attire", brands: ["attire", "wellness"], origin: "https://attiregeeks.com" });
}

describe("checkout", () => {
  it("can charge the same flat shipping as the Shopify store, plus the hand-ship rate", async () => {
    vi.stubEnv("SHIPPING_RATES", "flat");
    const c = await seedCatalog();
    await checkout([
      { variantId: c.m.id, quantity: 2 },
      { variantId: c.s30.id, quantity: 1 },
    ]);
    const opts = created[0].shipping_options!.map((o) => o.shipping_rate_data!);
    expect(opts.map((o) => o.fixed_amount!.amount)).toEqual([1129 + 1000]);
    expect(opts[0].display_name).toBe("Standard Shipping");
    expect(opts[0].metadata).toEqual({ printfulMethod: "STANDARD" });
    expect(printfulCalls.find((c) => c.path === "/shipping/rates")).toBeUndefined();
  });

  it("prices the cart from the database and offers Printful's live rates plus the hand-ship rate", async () => {
    const c = await seedCatalog();
    const url = await checkout([
      { variantId: c.m.id, quantity: 2 },
      { variantId: c.s30.id, quantity: 1 },
    ]);
    expect(url).toBe("https://checkout.stripe.test/pay");
    const [order] = await db.select().from(schema.orders);
    expect(order).toMatchObject({ subtotalCents: 3499 * 2 + 4500, paymentStatus: "pending", shippingCountry: "CA", shippingState: "ON", manualShippingCents: 1000, stripeSessionId: "cs_test_1" });
    expect(order.number).toBeGreaterThanOrEqual(1001);

    const params = created[0];
    expect(params.line_items).toHaveLength(2);
    expect(params.line_items![0].price_data).toMatchObject({ currency: "cad", unit_amount: 3499 });
    expect(params.shipping_address_collection?.allowed_countries).toEqual(["CA"]);
    expect(params.shipping_options!.map((o) => o.shipping_rate_data!.fixed_amount!.amount)).toEqual([849 + 1000, 2400 + 1000]);
    expect(params.shipping_options![0].shipping_rate_data!.display_name).toBe("Flat Rate");
    expect(params.adaptive_pricing).toEqual({ enabled: true });
    expect(params.metadata).toEqual({ orderNumber: String(order.number) });
    expect(params.success_url).toBe(`https://attiregeeks.com/orders/${order.token}?paid=1`);

    const rates = printfulCalls.find((c) => c.path === "/shipping/rates")!;
    expect(rates.body).toMatchObject({ recipient: { country_code: "CA", state_code: "ON" }, items: [{ variant_id: 4012, quantity: 2 }], currency: "CAD" });
  });

  it("never offers Printful's $0 free shipping, only its paid standard rates", async () => {
    const c = await seedCatalog();
    vi.stubGlobal("fetch", async () =>
      new Response(JSON.stringify({ code: 200, result: [
        { id: "STANDARD", name: "Free Shipping", rate: "0.00", currency: "CAD", minDeliveryDays: 4, maxDeliveryDays: 5 },
        { id: "STANDARD_CARBON_OFFSET", name: "Standard rate with CO2 offsetting", rate: "11.42", currency: "CAD", minDeliveryDays: 4, maxDeliveryDays: 5 },
      ] }), { status: 200 }),
    );
    await checkout([{ variantId: c.m.id, quantity: 1 }]);
    const opts = created[0].shipping_options!.map((o) => o.shipping_rate_data!);
    expect(opts.map((o) => [o.display_name, o.fixed_amount!.amount])).toEqual([["Standard rate with CO2 offsetting", 1142]]);
  });

  it("falls back to the standard zone price when Printful only quotes free shipping", async () => {
    const c = await seedCatalog();
    vi.stubGlobal("fetch", async () =>
      new Response(JSON.stringify({ code: 200, result: [{ id: "STANDARD", name: "Free Shipping", rate: "0.00", currency: "CAD" }] }), { status: 200 }),
    );
    await checkout([{ variantId: c.m.id, quantity: 1 }]);
    expect(created[0].shipping_options!.map((o) => o.shipping_rate_data!.fixed_amount!.amount)).toEqual([1129]);
  });

  it("refuses hidden products, products from another site, and missing provinces", async () => {
    const c = await seedCatalog();
    const { startCheckout, CheckoutError } = await import("@/server/checkout");
    await expect(checkout([{ variantId: c.old.id, quantity: 1 }])).rejects.toBeInstanceOf(CheckoutError);
    await expect(
      startCheckout({ lines: [{ variantId: c.s30.id, quantity: 1 }], country: "CA", state: "ON", brand: "attire", brands: ["attire"], origin: "https://a.test" }),
    ).rejects.toBeInstanceOf(CheckoutError);
    await expect(
      startCheckout({ lines: [{ variantId: c.m.id, quantity: 1 }], country: "US", state: "", brand: "attire", brands: ["attire"], origin: "https://a.test" }),
    ).rejects.toThrow(/state/);
  });

  it("uses only the flat rate when nothing ships from Printful", async () => {
    const c = await seedCatalog();
    const { startCheckout } = await import("@/server/checkout");
    await startCheckout({ lines: [{ variantId: c.s30.id, quantity: 1 }], country: "GB", brand: "attire", brands: ["attire", "wellness"], origin: "https://a.test" });
    expect(created[0].shipping_options!.map((o) => o.shipping_rate_data!.fixed_amount!.amount)).toEqual([2500]);
    expect(printfulCalls).toHaveLength(0);
  });
});

describe("after payment", () => {
  async function paidMixedOrder() {
    const c = await seedCatalog();
    await checkout([
      { variantId: c.m.id, quantity: 2 },
      { variantId: c.s30.id, quantity: 1 },
    ]);
    const [order] = await db.select().from(schema.orders);
    const { markOrderPaid } = await import("@/server/orders");
    const paid = await markOrderPaid(order.number, session(order.number), "STANDARD");
    return { c, order, paid };
  }

  it("sends apparel to Printful, alerts the team about shilajit, and emails a receipt", async () => {
    const { order, paid } = await paidMixedOrder();
    expect(paid).toMatchObject({ paymentStatus: "paid", email: "buyer@x.test", shippingCents: 1849, paidAmount: 8000, paidCurrency: "usd" });

    const create = printfulCalls.find((c) => c.method === "POST" && c.path.startsWith("/orders"))!;
    expect(create.path).toBe("/orders?confirm=true");
    expect(create.body).toMatchObject({
      external_id: `AG-${order.number}`,
      shipping: "STANDARD",
      recipient: { name: "Buyer Person", address1: "1 King St W", city: "Toronto", state_code: "ON", country_code: "CA", zip: "M5H 1A1", email: "buyer@x.test" },
      items: [{ variant_id: 4012, quantity: 2, retail_price: "34.99", files: [{ type: "default", url: "https://files.test/front.png" }] }],
      retail_costs: { currency: "CAD", shipping: "8.49" },
      packing_slip: { store_name: "AttireGeeks", custom_order_id: `#${order.number}`, logo_url: "https://shop.test/media/brand/attiregeeks-slip.png" },
    });
    expect((create.body as { packing_slip: { message: string } }).packing_slip.message).toContain("Thank you, Buyer.");

    const fs = await db.select().from(schema.fulfillments).where(eq(schema.fulfillments.orderNumber, order.number));
    expect(fs.find((f) => f.kind === "printful")).toMatchObject({ status: "submitted", printfulOrderId: "77000" });
    expect(fs.find((f) => f.kind === "manual")).toMatchObject({ status: "pending" });

    expect(sent.map((e) => e.to)).toEqual([["arsh@x.test"], "buyer@x.test"]);
    expect(sent[0].text).toContain("1 × Himalayan Shilajit (30g)");
    expect(sent[0].text).toContain("1 King St W");
    expect(sent[0].text).not.toContain("Faith Tee");
  });

  it("does nothing twice when Stripe repeats the event", async () => {
    const { order } = await paidMixedOrder();
    const { markOrderPaid } = await import("@/server/orders");
    expect(await markOrderPaid(order.number, session(order.number), "STANDARD")).toBeNull();
    expect(printfulCalls.filter((c) => c.method === "POST" && c.path.startsWith("/orders"))).toHaveLength(1);
    expect(sent).toHaveLength(2);
    expect(await db.select().from(schema.fulfillments)).toHaveLength(2);
  });

  it("still sends the order when Printful refuses the branded packing slip", async () => {
    refuseSlip = true;
    try {
      const { order } = await paidMixedOrder();
      const [pf] = await db.select().from(schema.fulfillments).where(eq(schema.fulfillments.kind, "printful"));
      expect(pf).toMatchObject({ status: "submitted", error: null });
      expect([...printfulOrders.keys()]).toEqual([`AG-${order.number}`]);
    } finally {
      refuseSlip = false;
    }
  });

  it("still sends the order when Printful refuses the inside neck label", async () => {
    refuseLabel = true;
    try {
      const c = await seedCatalog();
      await db.update(schema.variants).set({ printfulFiles: [{ type: "default", id: 11 }, { type: "label_inside", id: 12 }] }).where(eq(schema.variants.id, c.m.id));
      await checkout([{ variantId: c.m.id, quantity: 1 }]);
      const [order] = await db.select().from(schema.orders);
      const { markOrderPaid } = await import("@/server/orders");
      await markOrderPaid(order.number, session(order.number), "STANDARD");
      const [pf] = await db.select().from(schema.fulfillments).where(eq(schema.fulfillments.kind, "printful"));
      expect(pf).toMatchObject({ status: "submitted", error: null });
      const sends = printfulCalls.filter((x) => x.method === "POST" && x.path.startsWith("/orders"));
      expect(sends).toHaveLength(3); // as saved, on Printful's label template, then without
      expect(sends[2].body).toMatchObject({ items: [{ files: [{ type: "default", id: 11 }] }], packing_slip: { store_name: "AttireGeeks" } });
    } finally {
      refuseLabel = false;
    }
  });

  it("records tracking from Printful and emails the customer once", async () => {
    const { order } = await paidMixedOrder();
    printfulOrders.get(`AG-${order.number}`)!.status = "fulfilled";
    printfulOrders.get(`AG-${order.number}`)!.shipments = [
      { id: 1, carrier: "CANADA POST", service: "Expedited", tracking_number: "CP123", tracking_url: "https://track.test/CP123", shipped_at: 1765400000 },
    ];
    const { refreshFromPrintful } = await import("@/server/orders");
    sent.length = 0;
    const f = await refreshFromPrintful(`AG-${order.number}`);
    expect(f).toMatchObject({ status: "shipped", trackingNumber: "CP123", trackingUrl: "https://track.test/CP123", carrier: "CANADA POST Expedited" });
    await refreshFromPrintful(`AG-${order.number}`);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ to: "buyer@x.test", subject: `Your order #${order.number} has shipped` });
    expect(sent[0].text).toContain("2 × Faith Tee (M)");
    expect(sent[0].text).toContain("https://track.test/CP123");
    expect(sent[0].text).not.toContain("Shilajit"); // that part ships separately
  });

  it("lets the team mark shilajit shipped with tracking", async () => {
    const { order } = await paidMixedOrder();
    const [manual] = await db.select().from(schema.fulfillments).where(eq(schema.fulfillments.kind, "manual"));
    const { markManualShipped } = await import("@/server/orders");
    sent.length = 0;
    const f = await markManualShipped(manual.id, { carrier: "Canada Post", trackingNumber: "LX1", trackingUrl: "" });
    expect(f).toMatchObject({ status: "shipped", carrier: "Canada Post", trackingNumber: "LX1", trackingUrl: null });
    expect(sent).toHaveLength(1);
    expect(sent[0].text).toContain("Himalayan Shilajit");
    expect(sent[0].text).toContain(`https://shop.test/orders/${order.token}`);
  });

  it("marks a Printful send failed, alerts the team, and links (not duplicates) on retry", async () => {
    failCreate = "Recipient address is invalid";
    const { order } = await paidMixedOrder();
    const [pf] = await db.select().from(schema.fulfillments).where(eq(schema.fulfillments.kind, "printful"));
    expect(pf).toMatchObject({ status: "failed", error: "Recipient address is invalid" });
    expect(sent.some((e) => e.subject.includes("didn't reach Printful"))).toBe(true);

    failCreate = null;
    const { submitToPrintful } = await import("@/server/orders");
    expect(await submitToPrintful(pf.id)).toMatchObject({ status: "submitted", error: null });
    // Retrying again does nothing because it's already submitted
    await submitToPrintful(pf.id);
    // The refused send tries twice (the second time without the packing slip note), the retry once.
    expect(printfulCalls.filter((c) => c.method === "POST" && c.path.startsWith("/orders"))).toHaveLength(3);
    expect(printfulOrders.size).toBe(1);
    expect(order.number).toBeGreaterThan(1000);
  });
});
