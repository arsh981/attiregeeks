import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createHmac } from "node:crypto";
import { db, schema } from "@/db";
import { resetDb, seedCatalog } from "./helpers";

const sent: { to: string | string[]; subject: string; text: string }[] = [];
vi.mock("@/server/email", () => ({ sendEmail: async (e: (typeof sent)[number]) => (sent.push(e), true) }));

let disputes: unknown[] = [];
vi.mock("@/server/stripe", () => ({
  stripeEnabled: () => true,
  stripe: () => ({ disputes: { list: async () => ({ data: disputes }) } }),
}));

const { sendMorningBriefing, sendUrgentAlerts, ownerSnapshot } = await import("@/server/owner-reports");
const wa = await import("@/server/whatsapp");
const webhook = await import("@/app/api/whatsapp/webhook/route");

const NOW = new Date("2026-12-11T16:00:00Z");
const HOUR = 3600_000;
let waCalls: { url: string; body: { to: string; text: { body: string } } }[] = [];

async function order(n: { paidHoursAgo: number; kind: "printful" | "manual"; status: string; error?: string; total?: number }) {
  const [o] = await db
    .insert(schema.orders)
    .values({
      token: crypto.randomUUID(),
      email: "buyer@example.com",
      shippingCountry: "CA",
      currency: "cad",
      subtotalCents: n.total ?? 4500,
      totalCents: n.total ?? 4500,
      paymentStatus: "paid",
      paidAt: new Date(NOW.getTime() - n.paidHoursAgo * HOUR),
    })
    .returning();
  await db.insert(schema.orderItems).values({
    orderNumber: o.number,
    fulfillment: n.kind,
    productTitle: n.kind === "manual" ? "Himalayan Shilajit" : "Faith Tee",
    variantTitle: n.kind === "manual" ? "30g" : "M",
    quantity: 1,
    unitPriceCents: n.total ?? 4500,
  });
  await db.insert(schema.fulfillments).values({ orderNumber: o.number, kind: n.kind, status: n.status as "pending", error: n.error ?? null });
  return o.number;
}

beforeEach(async () => {
  await resetDb();
  await db.delete(schema.notices);
  await seedCatalog();
  sent.length = 0;
  disputes = [];
  waCalls = [];
  process.env.BRIEFING_EMAILS = "owner@example.com";
  process.env.WHATSAPP_TOKEN = "wa-token";
  process.env.WHATSAPP_PHONE_NUMBER_ID = "555";
  process.env.WHATSAPP_ALERTS_TO = "+1 778-000-0000";
  process.env.WHATSAPP_APP_SECRET = "app-secret";
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    waCalls.push({ url, body: JSON.parse(String(init.body)) });
    return new Response("{}", { status: 200 });
  });
});

afterEach(() => vi.unstubAllGlobals());

describe("morning briefing", () => {
  it("reports sales, orders to ship, Printful problems and disputes", async () => {
    const late = await order({ paidHoursAgo: 30, kind: "manual", status: "pending" });
    const fresh = await order({ paidHoursAgo: 2, kind: "manual", status: "pending", total: 9000 });
    const broken = await order({ paidHoursAgo: 5, kind: "printful", status: "on_hold", error: "Address can't be verified" });
    await order({ paidHoursAgo: 3, kind: "printful", status: "submitted" });
    await order({ paidHoursAgo: 40, kind: "manual", status: "shipped" });
    disputes = [{ id: "dp_1", amount: 4500, currency: "cad", reason: "fraudulent", status: "needs_response", evidence_details: { due_by: 1767225600 } }, { id: "dp_2", status: "won" }];

    await sendMorningBriefing(NOW);
    expect(sent).toHaveLength(1);
    const { to, subject, text } = sent[0];
    expect(to).toEqual(["owner@example.com"]);
    expect(subject).toContain("⚠️");
    expect(text).toContain("SALES (last 24 hours): 3 orders, $180.00");
    expect(text).toContain(`#${late}: 1× Himalayan Shilajit (30g), paid 30h ago (LATE)`);
    expect(text).toContain(`#${fresh}: 1× Himalayan Shilajit (30g), paid 2h ago → https://shop.test/admin/orders/${fresh}`);
    expect(text).toContain(`#${broken} on hold at Printful: Address can't be verified`);
    expect(text).toContain("PRINTFUL: 1 being made, 1 needs attention");
    expect(text).toContain("TO SHIP BY HAND: 2");
    expect(text).toContain("$45.00 dispute (fraudulent), answer by Dec 31");
    expect(text).not.toContain("dp_2");
  });

  it("is calm when there's nothing to do", async () => {
    await sendMorningBriefing(NOW);
    expect(sent[0].subject).not.toContain("⚠️");
    expect(sent[0].text).toContain("TO SHIP BY HAND: nothing waiting");
    expect(sent[0].text).toContain("PAYMENT DISPUTES: none");
  });
});

describe("urgent alerts", () => {
  it("sends each problem once", async () => {
    await order({ paidHoursAgo: 2, kind: "manual", status: "pending" }); // not late yet
    const late = await order({ paidHoursAgo: 26, kind: "manual", status: "pending" });
    await order({ paidHoursAgo: 1, kind: "printful", status: "failed", error: "Out of stock" });

    expect(await sendUrgentAlerts(NOW)).toMatchObject({ alerts: 2, email: true });
    expect(sent[0].text).toContain(`#${late} (1× Himalayan Shilajit (30g)) paid 26h ago and not shipped yet`);
    expect(sent[0].text).toContain("couldn't be sent to Printful: Out of stock");

    expect(await sendUrgentAlerts(new Date(NOW.getTime() + HOUR))).toEqual({ alerts: 0 });
    expect(sent).toHaveLength(1);

    disputes = [{ id: "dp_9", amount: 100, currency: "cad", reason: "general", status: "warning_needs_response" }];
    expect(await sendUrgentAlerts(new Date(NOW.getTime() + 2 * HOUR))).toMatchObject({ alerts: 1 });
  });

  it("sends nothing when all is well", async () => {
    await order({ paidHoursAgo: 3, kind: "manual", status: "pending" });
    expect(await sendUrgentAlerts(NOW)).toEqual({ alerts: 0 });
    expect(sent).toHaveLength(0);
  });

  it("ignores unpaid orders", async () => {
    const s = await ownerSnapshot(NOW);
    expect(s.toShip).toHaveLength(0);
  });
});

describe("WhatsApp stays free", () => {
  it("doesn't send until the owner has messaged in the last 24 hours", async () => {
    expect(await sendMorningBriefing(NOW)).toMatchObject({ email: true, whatsapp: "window_closed" });
    expect(waCalls).toHaveLength(0);

    await wa.recordInbound(new Date(NOW.getTime() - 3 * HOUR));
    expect(await sendMorningBriefing(NOW)).toMatchObject({ whatsapp: "sent" });
    expect(waCalls[0].url).toBe("https://graph.facebook.com/v23.0/555/messages");
    expect(waCalls[0].body.to).toBe("17780000000");
    expect(waCalls[0].body.text.body).toContain("morning briefing");

    // 24 hours after their message the window is closed again.
    expect(await sendMorningBriefing(new Date(NOW.getTime() + 21 * HOUR))).toMatchObject({ whatsapp: "window_closed" });
  });

  it("without the webhook, tries anyway and treats Meta's 24-hour refusal as window_closed", async () => {
    delete process.env.WHATSAPP_APP_SECRET;
    expect(await sendMorningBriefing(NOW)).toMatchObject({ whatsapp: "sent" });
    expect(waCalls).toHaveLength(1);
  });

  it("is off without WhatsApp settings", async () => {
    delete process.env.WHATSAPP_TOKEN;
    await wa.recordInbound(NOW);
    expect(await sendMorningBriefing(NOW)).toMatchObject({ whatsapp: "off" });
  });

  it("webhook records the owner's messages, only when signed by Meta", async () => {
    const payload = JSON.stringify({
      entry: [{ changes: [{ value: { messages: [{ from: "15550001111", timestamp: "1765400000" }, { from: "17780000000", timestamp: String(NOW.getTime() / 1000) }] } }] }],
    });
    const sig = "sha256=" + createHmac("sha256", "app-secret").update(payload).digest("hex");

    const bad = await webhook.POST(new Request("https://shop.test/api/whatsapp/webhook", { method: "POST", body: payload, headers: { "x-hub-signature-256": "sha256=00" } }));
    expect(bad.status).toBe(403);
    expect(await wa.lastInboundAt()).toBeNull();

    const ok = await webhook.POST(new Request("https://shop.test/api/whatsapp/webhook", { method: "POST", body: payload, headers: { "x-hub-signature-256": sig } }));
    expect(ok.status).toBe(200);
    expect((await wa.lastInboundAt())?.getTime()).toBe(NOW.getTime());

    // An older message never moves the time back.
    await wa.recordInbound(new Date(NOW.getTime() - 10 * HOUR));
    expect((await wa.lastInboundAt())?.getTime()).toBe(NOW.getTime());
  });

  it("webhook verification echoes Meta's challenge with the right token", async () => {
    process.env.WHATSAPP_VERIFY_TOKEN = "verify-me";
    const ok = await webhook.GET(new Request("https://shop.test/api/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=verify-me&hub.challenge=42"));
    expect(await ok.text()).toBe("42");
    const bad = await webhook.GET(new Request("https://shop.test/api/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=nope&hub.challenge=42"));
    expect(bad.status).toBe(403);
  });
});
