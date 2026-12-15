import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db, schema } from "@/db";
import { resetDb, seedCatalog } from "./helpers";

vi.mock("@/server/site", () => ({
  getSite: async () => ({ brand: "attire", brands: ["attire"], origin: "https://shop.test", name: "AttireGeeks" }),
}));

const { useAiBinding, usedToday } = await import("@/server/ai");
const chat = await import("@/server/support-chat");
const route = await import("@/app/api/chat/route");

type Call = { model: string; input: { messages: { role: string; content: string }[]; max_tokens: number } };
let calls: Call[] = [];

function fakeAi(response = "Shipping takes 5-8 business days.") {
  useAiBinding({
    run: async (model: string, input: unknown) => {
      calls.push({ model, input: input as Call["input"] });
      return { response, usage: { prompt_tokens: 2000, completion_tokens: 50 } };
    },
  });
}

async function post(messages: unknown) {
  const res = await route.POST(new Request("https://shop.test/api/chat", { method: "POST", body: JSON.stringify({ messages }) }));
  return { status: res.status, body: (await res.json()) as { reply?: string; ai?: boolean } };
}

async function paidOrder() {
  const [o] = await db
    .insert(schema.orders)
    .values({ token: "t1", email: "Sam@Example.com", shippingCountry: "CA", currency: "cad", subtotalCents: 3499, totalCents: 3499, paymentStatus: "paid", paidAt: new Date() })
    .returning();
  await db.insert(schema.orderItems).values({ orderNumber: o.number, fulfillment: "printful", productTitle: "Faith Tee", variantTitle: "M", quantity: 1, unitPriceCents: 3499 });
  await db.insert(schema.fulfillments).values({ orderNumber: o.number, kind: "printful", status: "shipped", carrier: "USPS", trackingUrl: "https://track.test/1" });
  return o.number;
}

beforeEach(async () => {
  await resetDb();
  await db.delete(schema.aiUsage);
  await seedCatalog();
  await db.insert(schema.pages).values({ slug: "shipping-policy", title: "Shipping policy", body: "Orders ship in 2-5 days." });
  calls = [];
  delete process.env.AI_DAILY_NEURONS;
  delete process.env.AI_CHAT;
  fakeAi();
});

afterEach(() => useAiBinding(undefined));

describe("shop assistant", () => {
  it("answers with the AI, given the products and policies", async () => {
    const { status, body } = await post([{ role: "user", content: "How long is shipping?" }]);
    expect(status).toBe(200);
    expect(body).toEqual({ reply: "Shipping takes 5-8 business days.", ai: true });
    const system = calls[0].input.messages[0].content;
    expect(calls[0].model).toBe("@cf/meta/llama-3.1-8b-instruct-fp8-fast");
    expect(system).toContain("Faith Tee (T-Shirts) $34.99 https://shop.test/products/faith-tee");
    expect(system).toContain("Orders ship in 2-5 days.");
    expect(system).not.toContain("Shilajit"); // not on this site
    expect(system).not.toContain("Old thing"); // hidden product
    expect(calls[0].input.messages.at(-1)).toEqual({ role: "user", content: "How long is shipping?" });
    expect(await usedToday()).toBeGreaterThan(0);
  });

  it("shares order status only when number and email match", async () => {
    const n = await paidOrder();
    await post([{ role: "user", content: `where is order #${n}?` }]);
    expect(calls[0].input.messages[0].content).toContain("hasn't given the email");
    expect(calls[0].input.messages[0].content).not.toContain("track.test");

    await post([
      { role: "user", content: `where is order #${n}?` },
      { role: "assistant", content: "What email did you use?" },
      { role: "user", content: "wrong@example.com" },
    ]);
    expect(calls[1].input.messages[0].content).toContain(`No order #${n} was found`);

    await post([
      { role: "user", content: `where is order #${n}?` },
      { role: "assistant", content: "What email did you use?" },
      { role: "user", content: "it's sam@example.com" },
    ]);
    expect(calls[2].input.messages[0].content).toContain("Clothing: shipped with USPS, tracking: https://track.test/1");
  });

  it("stops using AI at the daily budget and answers from the FAQ", async () => {
    process.env.AI_DAILY_NEURONS = "5";
    const { body } = await post([{ role: "user", content: "how long does shipping take?" }]);
    expect(body).toEqual({ reply: "Shipping times and costs are here: https://shop.test/pages/shipping-policy", ai: false });
    expect(calls).toHaveLength(0);
  });

  it("falls back when AI isn't available, including order lookups", async () => {
    useAiBinding(null);
    const n = await paidOrder();
    const { body } = await post([{ role: "user", content: `order ${n}, email sam@example.com` }]);
    expect(body.ai).toBe(false);
    expect(body.reply).toContain(`Order #${n}`);
    expect(body.reply).toContain("tracking: https://track.test/1");
    expect((await post([{ role: "user", content: "do you sell gift cards?" }])).body.reply).toContain("Talk to a person");
  });

  it("rejects junk and can be turned off", async () => {
    expect((await post("nope")).status).toBe(400);
    expect((await post([{ role: "assistant", content: "hi" }])).status).toBe(400);
    process.env.AI_CHAT = "0";
    expect((await post([{ role: "user", content: "hi" }])).status).toBe(404);
  });

  it("keeps only the last turns, trimmed", () => {
    const many = Array.from({ length: 20 }, (_, i) => ({ role: i % 2 ? "assistant" : "user", content: `m${i}` }));
    many.push({ role: "user", content: "x".repeat(2000) });
    const turns = chat.cleanTurns(many);
    expect(turns.length).toBeLessThanOrEqual(8);
    expect(turns[0].role).toBe("user");
    expect(turns.at(-1)!.content).toHaveLength(600);
  });

  it("tells the wellness assistant not to make health claims", () => {
    expect(chat.systemPrompt("wellness", "", null)).toContain("Never make health or medical claims");
    expect(chat.systemPrompt("attire", "", null)).not.toContain("medical");
  });
});
