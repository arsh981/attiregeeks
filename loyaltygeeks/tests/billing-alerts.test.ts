import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type Stripe from "stripe";
import { db, schema } from "@/db";
import { eq } from "drizzle-orm";
import { handleBillingEvent } from "@/server/billing";
import { setTransportForTests } from "@/server/messaging";
import { createBusiness } from "@/server/onboarding";

const create = vi.fn();
const retrieve = vi.fn(async () => ({ email: "tv@shop.test" }));
let enabled = true;
vi.mock("@/server/stripe", () => ({
  stripeEnabled: () => enabled,
  stripe: () => ({ checkout: { sessions: { create } }, customers: { retrieve } }),
}));
import { POST } from "@/app/api/signage/checkout/route";

const PACK = "price_1Umrx3FgyOMhPXlSXTLJYQ97";
let sent: { to: string; subject: string; text: string }[] = [];
let works = true;

const event = (type: string, object: unknown) => handleBillingEvent({ type, data: { object } } as unknown as Stripe.Event);
const invoice = (over: object = {}) => ({
  id: `in_${randomUUID()}`,
  billing_reason: "subscription_cycle",
  customer_email: "tv@shop.test",
  customer_name: null,
  amount_due: 5000,
  currency: "cad",
  period_start: Date.UTC(2027, 0, 1, 12) / 1000,
  next_payment_attempt: Date.UTC(2027, 1, 4, 12) / 1000,
  hosted_invoice_url: "https://invoice.stripe.com/i/x",
  parent: { subscription_details: { metadata: {} } },
  lines: { data: [{ pricing: { price_details: { price: PACK } } }] },
  ...over,
});
const sub = (over: object = {}) => ({
  id: `sub_${randomUUID()}`,
  status: "canceled",
  customer: "cus_1",
  metadata: {},
  cancellation_details: { reason: "cancellation_requested" },
  items: { data: [{ current_period_end: 1_900_000_000, price: { id: PACK, lookup_key: null } }] },
  ...over,
});
const newOrg = async () =>
  (await createBusiness({ businessName: "Alert Cafe", locationName: "Main", ownerName: "Bo", email: `alert-${randomUUID()}@test.dev`, password: "password123" })).org.id as string;

beforeEach(() => {
  sent = [];
  works = true;
  enabled = true;
  create.mockReset();
  vi.stubEnv("PLATFORM_ADMIN_EMAILS", "admin@test.dev");
  setTransportForTests({
    email: async (m) => {
      sent.push(m);
      return works ? { ok: true, providerId: "1" } : { ok: false, error: "down" };
    },
  });
});
afterEach(() => {
  vi.unstubAllEnvs();
  setTransportForTests(null);
});

describe("billing alerts", () => {
  it("emails once per failed SignageGeeks invoice, with the day screens pause", async () => {
    const inv = invoice();
    await event("invoice.payment_failed", inv);
    await event("invoice.payment_failed", inv);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ to: "admin@test.dev", subject: "SignageGeeks: payment failed for tv@shop.test" });
    expect(sent[0].text).toContain("$50.00 CAD");
    expect(sent[0].text).toContain("around February 5, 2027");
  });

  it("names the business for LoyaltyGeeks, and says when access stops", async () => {
    const orgId = await newOrg();
    const metadata = { app: "loyaltygeeks", orgId, plan: "growth" };
    await event("invoice.payment_failed", invoice({ parent: { subscription_details: { metadata } }, lines: { data: [] } }));
    const s = sub({ metadata, status: "active" });
    await event("customer.subscription.updated", s);
    expect(sent).toHaveLength(1);
    await event("customer.subscription.deleted", { ...s, status: "canceled", cancellation_details: { reason: "payment_failed" } });
    expect(sent.map((m) => m.subject)).toEqual(["LoyaltyGeeks: payment failed for Alert Cafe", "LoyaltyGeeks: Alert Cafe is no longer subscribed"]);
    expect(sent[1].text).toContain("because the payment didn't go through");
  });

  it("stays quiet for a business that keeps access through Clover", async () => {
    const orgId = await newOrg();
    await db.update(schema.organizations).set({ freeViaClover: true }).where(eq(schema.organizations.id, orgId));
    await event("customer.subscription.deleted", sub({ metadata: { app: "loyaltygeeks", orgId } }));
    expect(sent).toHaveLength(0);
  });

  it("emails when a SignageGeeks customer cancels", async () => {
    await event("customer.subscription.deleted", sub());
    expect(sent[0].subject).toBe("SignageGeeks: tv@shop.test is no longer subscribed");
    expect(sent[0].text).toContain("because it was cancelled");
  });

  it("ignores the clothing store and first payments that fail at checkout", async () => {
    await event("invoice.payment_failed", invoice({ lines: { data: [{ pricing: { price_details: { price: "price_shirt" } } }] } }));
    await event("invoice.payment_failed", invoice({ billing_reason: "subscription_create" }));
    await event("customer.subscription.deleted", sub({ items: { data: [{ price: { id: "price_shirt" } }] } }));
    expect(sent).toHaveLength(0);
  });

  it("fails the webhook when the email can't be sent, so Stripe's next delivery sends it", async () => {
    works = false;
    const inv = invoice();
    await expect(event("invoice.payment_failed", inv)).rejects.toThrow();
    works = true;
    await event("invoice.payment_failed", inv);
    expect(sent).toHaveLength(2);
  });
});

describe("SignageGeeks checkout", () => {
  const post = (b: unknown) => POST(new Request("http://x/api/signage/checkout", { method: "POST", body: JSON.stringify(b) }));

  it("carries the plan, the number and the login email to Stripe", async () => {
    create.mockResolvedValue({ url: "https://checkout.stripe.com/c/1" });
    const r = await post({ plan: "pack5", quantity: 2, email: "TV@Shop.test" });
    expect(await r.json()).toEqual({ url: "https://checkout.stripe.com/c/1" });
    expect(create.mock.calls[0][0]).toMatchObject({
      mode: "subscription",
      customer_email: "tv@shop.test",
      line_items: [{ price: PACK, quantity: 2 }],
      subscription_data: { metadata: { app: "signagegeeks" } },
    });
  });

  it("refuses bad input and answers errors when Stripe is off or fails", async () => {
    for (const b of [null, { plan: "x", quantity: 1, email: "a@b.co" }, { plan: "single", quantity: 0, email: "a@b.co" }, { plan: "single", quantity: 1, email: "nope" }])
      expect((await post(b)).status).toBe(400);
    expect(create).not.toHaveBeenCalled();
    create.mockRejectedValue(new Error("no"));
    expect((await post({ plan: "single", quantity: 1, email: "a@b.co" })).status).toBe(502);
    enabled = false;
    expect((await post({ plan: "single", quantity: 1, email: "a@b.co" })).status).toBe(503);
  });
});
