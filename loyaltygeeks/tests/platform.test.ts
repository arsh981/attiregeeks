import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { placeOrder, recordInStoreSale, setOrderStatus } from "@/server/orders";
import { upsertCustomer } from "@/server/customers";
import { countSegment } from "@/server/segments";
import { runAutomation, ensureAutomations, runAllAutomations } from "@/server/automations";
import { createBusiness } from "@/server/onboarding";
import { sendReviewRequest, draftReplyForReview } from "@/server/reviews";
import { setTransportForTests } from "@/server/messaging";
import { cronKey } from "@/lib/cron-key";
import { POST as cronPost } from "@/app/api/cron/automations/route";

let org: typeof schema.organizations.$inferSelect;
let locA: typeof schema.locations.$inferSelect;
let locB: typeof schema.locations.$inferSelect;
let latte: typeof schema.menuItems.$inferSelect;

beforeEach(async () => {
  [org] = await db
    .insert(schema.organizations)
    .values({ name: "Test Cafe", slug: `t-${randomUUID()}`, taxRateBps: 0 })
    .returning();
  [locA, locB] = await db
    .insert(schema.locations)
    .values([
      { orgId: org.id, name: "A", slug: "a" },
      { orgId: org.id, name: "B", slug: "b", isFranchise: true },
    ])
    .returning();
  [latte] = await db.insert(schema.menuItems).values({ orgId: org.id, name: "Latte", priceCents: 500 }).returning();
});

afterAll(async () => {
  // Removes everything created by these tests (cascades).
  await db.delete(schema.organizations).where(eq(schema.organizations.name, "Test Cafe"));
});

const getCustomer = async (id: string) => (await db.select().from(schema.customers).where(eq(schema.customers.id, id)))[0];

describe("online ordering + loyalty", () => {
  it("creates the customer, the order and earns points", async () => {
    const order = await placeOrder({
      orgId: org.id,
      locationId: locA.id,
      channel: "online",
      items: [{ menuItemId: latte.id, quantity: 3 }],
      customer: { name: "Priya", phone: "604-555-0101" },
    });
    expect(order.totalCents).toBe(1500);
    expect(order.pointsEarned).toBe(150);
    const c = await getCustomer(order.customerId!);
    expect(c.phone).toBe("+16045550101");
    expect(c.pointsBalance).toBe(150);
    expect(c.visitCount).toBe(1);
    const ledger = await db.select().from(schema.pointsTransactions).where(eq(schema.pointsTransactions.customerId, c.id));
    expect(ledger.map((l) => l.points)).toEqual([150]);
  });

  it("shares points across locations and online/in-store", async () => {
    const sale = await recordInStoreSale({ orgId: org.id, locationId: locB.id, amountCents: 9500, customer: { phone: "6045550101" } });
    expect(sale.points).toBe(950);
    const order = await placeOrder({
      orgId: org.id,
      locationId: locA.id,
      channel: "online",
      items: [{ menuItemId: latte.id, quantity: 1 }],
      customer: { name: "Priya", phone: "+1 (604) 555-0101" },
    });
    expect(order.customerId).toBe(sale.customer.id);
    expect((await getCustomer(sale.customer.id)).pointsBalance).toBe(1000);
  });

  it("redeems a reward and cancelling gives it back", async () => {
    const c = await upsertCustomer(db, org.id, { phone: "6045550199", name: "R" });
    await db.update(schema.customers).set({ pointsBalance: 1200 }).where(eq(schema.customers.id, c.id));
    const order = await placeOrder({
      orgId: org.id,
      locationId: locA.id,
      channel: "online",
      items: [{ menuItemId: latte.id, quantity: 4 }],
      customer: { phone: "6045550199" },
      redeemReward: true,
    });
    expect(order.discountCents).toBe(1000);
    expect(order.totalCents).toBe(1000);
    expect((await getCustomer(c.id)).pointsBalance).toBe(1200 - 1000 + 100);

    await setOrderStatus(org.id, order.id, "cancelled");
    expect((await getCustomer(c.id)).pointsBalance).toBe(1200);
    await expect(setOrderStatus(org.id, order.id, "cancelled")).rejects.toThrow(/already cancelled/);
  });

  it("refuses hidden items and paused locations", async () => {
    await db.update(schema.menuItems).set({ active: false }).where(eq(schema.menuItems.id, latte.id));
    await expect(
      placeOrder({ orgId: org.id, locationId: locA.id, channel: "online", items: [{ menuItemId: latte.id, quantity: 1 }], customer: { phone: "6045550000" } }),
    ).rejects.toThrow(/no longer available/);
    await db.update(schema.locations).set({ acceptingOrders: false }).where(eq(schema.locations.id, locB.id));
    await expect(
      placeOrder({ orgId: org.id, locationId: locB.id, channel: "online", items: [{ menuItemId: latte.id, quantity: 1 }], customer: { phone: "6045550000" } }),
    ).rejects.toThrow(/isn't taking online orders/);
  });

  it("never lets a balance go negative", async () => {
    const c = await upsertCustomer(db, org.id, { phone: "6045550111" });
    const { redeemRewardInStore } = await import("@/server/orders");
    await expect(redeemRewardInStore({ orgId: org.id, locationId: locA.id, customerId: c.id })).rejects.toThrow(/Not enough points/);
    expect((await getCustomer(c.id)).pointsBalance).toBe(0);
  });
});

describe("Loyalty program", () => {
  it("lets an owner set reward levels that work online and at the counter", async () => {
    const { getRewards, saveRewardLevels, applyPoints, upsertCustomer } = await import("@/server/customers");
    const { redeemRewardInStore, placeOrder } = await import("@/server/orders");
    const biz = await createBusiness({ businessName: "Levels Cafe", locationName: "Main", ownerName: "Lee", email: `l-${randomUUID()}@test.dev`, password: "password123" });
    const [loc] = await db.select().from(schema.locations).where(eq(schema.locations.orgId, biz.org.id));
    const levels = [
      { points: 10000, valueCents: 500 },
      { points: 20000, valueCents: 1000 },
      { points: 30000, valueCents: 1500 },
    ];
    await saveRewardLevels(biz.org, levels);
    const [saved] = await db.select().from(schema.organizations).where(eq(schema.organizations.id, biz.org.id));
    expect(saved).toMatchObject({ rewardThreshold: 10000, rewardValueCents: 500 });
    const menu = await getRewards(biz.org.id);
    expect(menu.map((r) => [r.name, r.pointsCost])).toEqual([["$10 off", 20000], ["$15 off", 30000]]);

    // Saving again keeps unchanged levels and swaps out the changed one.
    await saveRewardLevels(biz.org, [levels[0], levels[1], { points: 30000, valueCents: 1600 }]);
    const again = await getRewards(biz.org.id);
    expect(again[0].id).toBe(menu[0].id);
    expect(again[1]).toMatchObject({ valueCents: 1600 });
    expect(again[1].id).not.toBe(menu[1].id);

    const contact = { name: "Lou", phone: "+16045550177" };
    const c = await upsertCustomer(db, biz.org.id, contact);
    await db.transaction((tx) => applyPoints(tx, { orgId: biz.org.id, customerId: c.id, points: 45000, type: "adjust" }));
    const [item] = await db.insert(schema.menuItems).values({ orgId: biz.org.id, name: "Platter", priceCents: 4000 }).returning();
    const [coffee] = await db.insert(schema.rewards).values({ orgId: biz.org.id, name: "Free coffee", pointsCost: 100 }).returning();
    const order = (rewardId: string) =>
      placeOrder({ orgId: biz.org.id, locationId: loc.id, channel: "online", items: [{ menuItemId: item.id, quantity: 1 }], customer: contact, redeemReward: true, rewardId });
    expect(await order(again[0].id)).toMatchObject({ discountCents: 1000, pointsRedeemed: 20000 });
    await expect(order(menu[1].id)).rejects.toThrow(/isn't available/);
    await expect(order(coffee.id)).rejects.toThrow(/only be used at the counter/);
    await redeemRewardInStore({ orgId: biz.org.id, locationId: loc.id, customerId: c.id });
    await expect(redeemRewardInStore({ orgId: biz.org.id, locationId: loc.id, customerId: c.id, rewardId: again[1].id })).rejects.toThrow(/Not enough points/);
  });

  it("gives VIP tiers bonus points and redeems rewards from the menu", async () => {
    await db
      .update(schema.organizations)
      .set({ tiers: [{ name: "Gold", minPoints: 1000, bonusPct: 50 }] })
      .where(eq(schema.organizations.id, org.id));
    const first = await recordInStoreSale({ orgId: org.id, locationId: locA.id, amountCents: 10000, customer: { phone: "6045550190" } });
    expect(first.points).toBe(1000); // not Gold yet
    const second = await recordInStoreSale({ orgId: org.id, locationId: locA.id, amountCents: 1000, customer: { phone: "6045550190" } });
    expect(second.points).toBe(150); // Gold: +50%

    const [coffee] = await db.insert(schema.rewards).values({ orgId: org.id, name: "Free coffee", pointsCost: 400 }).returning();
    const { redeemRewardInStore } = await import("@/server/orders");
    await redeemRewardInStore({ orgId: org.id, locationId: locA.id, customerId: first.customer.id, rewardId: coffee.id });
    const c = await getCustomer(first.customer.id);
    expect(c.pointsBalance).toBe(750);
    expect(c.lifetimePoints).toBe(1150);

    // Scanned card: points for a purchase on the customer by id, Gold bonus included.
    const scanned = await recordInStoreSale({ orgId: org.id, locationId: locA.id, amountCents: 2000, customer: { id: first.customer.id } });
    expect(scanned.points).toBe(300);
    expect(scanned.customer.id).toBe(first.customer.id);

    const [other] = await db.insert(schema.organizations).values({ name: "Other", slug: `o-${randomUUID()}` }).returning();
    const [foreign] = await db.insert(schema.rewards).values({ orgId: other.id, name: "Theirs", pointsCost: 1 }).returning();
    await expect(
      redeemRewardInStore({ orgId: org.id, locationId: locA.id, customerId: first.customer.id, rewardId: foreign.id }),
    ).rejects.toThrow(/isn't available/);
    await expect(
      recordInStoreSale({ orgId: other.id, locationId: locA.id, amountCents: 100, customer: { id: first.customer.id } }),
    ).rejects.toThrow(/Customer not found/);
  });
});

describe("CRM", () => {
  it("dedupes contacts by phone or email and fills blanks", async () => {
    const a = await upsertCustomer(db, org.id, { phone: "604 555 0123" });
    const b = await upsertCustomer(db, org.id, { phone: "+16045550123", email: "Me@Example.com", name: "Me" });
    expect(b.id).toBe(a.id);
    expect(b.email).toBe("me@example.com");
    expect(b.name).toBe("Me");
    const c = await upsertCustomer(db, org.id, { email: "me@example.com" });
    expect(c.id).toBe(a.id);
  });

  it("counts segments", async () => {
    const day = 86400_000;
    await db.insert(schema.customers).values([
      { orgId: org.id, phone: "+1", visitCount: 12, lastVisitAt: new Date(Date.now() - 2 * day), tags: ["vip"], birthday: "1990-03-04" },
      { orgId: org.id, phone: "+2", visitCount: 3, lastVisitAt: new Date(Date.now() - 60 * day), homeLocationId: locB.id },
      { orgId: org.id, phone: "+3", visitCount: 0 },
    ]);
    expect(await countSegment(org.id, {})).toBe(3);
    expect(await countSegment(org.id, { minVisits: 10 })).toBe(1);
    expect(await countSegment(org.id, { inactiveDays: 30 })).toBe(1);
    expect(await countSegment(org.id, { activeWithinDays: 7, tag: "vip" })).toBe(1);
    expect(await countSegment(org.id, { birthdayMonth: 3 })).toBe(1);
    expect(await countSegment(org.id, { locationId: locB.id })).toBe(1);
  });
});

describe("automations", () => {
  const ok = async () => ({ ok: true as const, providerId: randomUUID() });
  beforeEach(() => setTransportForTests({ email: ok, sms: ok }));
  afterEach(() => setTransportForTests(null));

  const turnOn = async (type: "win_back" | "review_request") => {
    await ensureAutomations(org.id);
    await db.update(schema.automations).set({ enabled: true }).where(and(eq(schema.automations.orgId, org.id), eq(schema.automations.type, type)));
  };

  it("the daily run skips people who lapsed long ago; Run now includes them", async () => {
    await turnOn("win_back");
    const ago = (d: number) => new Date(Date.now() - d * 86400_000);
    await db.insert(schema.customers).values([
      { orgId: org.id, name: "Just lapsed", email: "a@x.test", marketingOptIn: true, lastVisitAt: ago(31) },
      { orgId: org.id, name: "Long gone", email: "b@x.test", marketingOptIn: true, lastVisitAt: ago(200) },
    ]);
    expect(await runAutomation(org.id, "win_back", { daily: true })).toBe(1);
    expect(await runAutomation(org.id, "win_back", { force: true })).toBe(1);
  });

  it("gives no bonus points to someone it can't message", async () => {
    setTransportForTests({ email: ok }); // texting not set up
    await ensureAutomations(org.id);
    const [c] = await db
      .insert(schema.customers)
      .values({ orgId: org.id, phone: "+15550009", marketingOptIn: true, lastVisitAt: new Date(Date.now() - 40 * 86400_000) })
      .returning();
    expect(await runAutomation(org.id, "win_back", { force: true })).toBe(0);
    expect((await getCustomer(c.id)).pointsBalance).toBe(0);
  });

  it("asks a customer for one review across several orders, by email when texting is off", async () => {
    setTransportForTests({ email: ok });
    await turnOn("review_request");
    const [c] = await db.insert(schema.customers).values({ orgId: org.id, phone: "+15550010", email: "r@x.test", marketingOptIn: true }).returning();
    await db.insert(schema.orders).values(
      [3, 5, 24 * 5].map((h) => ({
        orgId: org.id, locationId: locA.id, customerId: c.id, channel: "in_store" as const, status: "completed" as const,
        subtotalCents: 500, taxCents: 0, totalCents: 500, createdAt: new Date(Date.now() - h * 3600_000),
      })),
    );
    expect(await runAutomation(org.id, "review_request", { daily: true })).toBe(1);
    expect(await runAutomation(org.id, "review_request", { daily: true })).toBe(0);
    const msgs = await db.select().from(schema.messages).where(eq(schema.messages.customerId, c.id));
    expect(msgs.map((m) => [m.channel, m.status])).toEqual([["email", "sent"]]);
  });

  it("only the Worker's timer key can start the daily run", async () => {
    const call = (key: string) => cronPost(new Request("http://x/api/cron/automations", { method: "POST", headers: { authorization: `Bearer ${key}` } }));
    expect((await call("undefined")).status).toBe(401);
    expect((await call(cronKey({ DATABASE_URL: "other" })!)).status).toBe(401);
    expect(cronKey({})).toBeNull();
    expect((await call(cronKey({ DATABASE_URL: process.env.DATABASE_URL })!)).status).toBe(200);
  });

  it("win-back sends once per lapse with bonus points, only to opted-in customers", async () => {
    await ensureAutomations(org.id);
    const old = new Date(Date.now() - 40 * 86400_000);
    const [yes, no] = await db
      .insert(schema.customers)
      .values([
        { orgId: org.id, name: "Lapsed Lou", email: "lou@x.test", marketingOptIn: true, lastVisitAt: old },
        { orgId: org.id, name: "No Optin", email: "no@x.test", marketingOptIn: false, lastVisitAt: old },
      ])
      .returning();
    expect(await runAutomation(org.id, "win_back")).toBe(0); // disabled by default
    expect(await runAutomation(org.id, "win_back", { force: true })).toBe(1);
    expect(await runAutomation(org.id, "win_back", { force: true })).toBe(0); // deduped
    expect((await getCustomer(yes.id)).pointsBalance).toBe(200);
    expect((await getCustomer(no.id)).pointsBalance).toBe(0);
    const [msg] = await db.select().from(schema.messages).where(eq(schema.messages.customerId, yes.id));
    expect(msg.subject).toBe("We miss you at Test Cafe");
    expect(msg.body).toContain("Hi Lapsed");
  });

  it("birthday runs only on the birthday, once a year", async () => {
    await ensureAutomations(org.id);
    await db
      .update(schema.automations)
      .set({ enabled: true })
      .where(and(eq(schema.automations.orgId, org.id), eq(schema.automations.type, "birthday")));
    const today = new Date();
    const bday = `1995-${String(today.getUTCMonth() + 1).padStart(2, "0")}-${String(today.getUTCDate()).padStart(2, "0")}`;
    const [c] = await db
      .insert(schema.customers)
      .values({ orgId: org.id, phone: "+15550001", marketingOptIn: true, birthday: bday })
      .returning();
    expect(await runAutomation(org.id, "birthday")).toBe(1);
    expect(await runAutomation(org.id, "birthday")).toBe(0);
    expect((await getCustomer(c.id)).pointsBalance).toBe(500);
    const all = await runAllAutomations();
    expect(all.filter((r) => r.orgId === org.id)).toEqual([{ orgId: org.id, type: "birthday", sent: 0 }]);
  });

  it("review requests go out once per completed order", async () => {
    await ensureAutomations(org.id);
    const order = await placeOrder({
      orgId: org.id,
      locationId: locA.id,
      channel: "online",
      items: [{ menuItemId: latte.id, quantity: 1 }],
      customer: { name: "Rev", phone: "6045550777", marketingOptIn: true },
    });
    await setOrderStatus(org.id, order.id, "completed");
    await db.update(schema.orders).set({ createdAt: new Date(Date.now() - 3 * 3600_000) }).where(eq(schema.orders.id, order.id));
    expect(await runAutomation(org.id, "review_request", { force: true })).toBe(1);
    expect(await runAutomation(org.id, "review_request", { force: true })).toBe(0);
    const [req] = await db.select().from(schema.reviewRequests).where(eq(schema.reviewRequests.orderId, order.id));
    expect(req.token.length).toBeGreaterThan(10);
  });
});

describe("reviews", () => {
  it("drafts a template reply without an API key", async () => {
    const [r] = await db
      .insert(schema.reviews)
      .values({ orgId: org.id, source: "google", rating: 2, authorName: "Alex P.", body: "Slow line" })
      .returning();
    const d = await draftReplyForReview(org.id, r.id);
    expect(d.source).toBe("template");
    expect(d.text).toContain("Hi Alex");
    const [after] = await db.select().from(schema.reviews).where(eq(schema.reviews.id, r.id));
    expect(after.status).toBe("drafted");
  });

  it("won't draft for another business's review", async () => {
    const [r] = await db.insert(schema.reviews).values({ orgId: org.id, source: "google", rating: 5 }).returning();
    await expect(draftReplyForReview(randomUUID(), r.id)).rejects.toThrow(/not found/);
  });

  it("manual review request uses SMS when there is a phone", async () => {
    const c = await upsertCustomer(db, org.id, { phone: "6045550888", name: "Sam" });
    await sendReviewRequest({ orgId: org.id, customerId: c.id });
    const [m] = await db.select().from(schema.messages).where(eq(schema.messages.customerId, c.id));
    expect(m.channel).toBe("sms");
    expect(m.body).toMatch(/^Test Cafe: .*\/r\/[\w-]+ Reply STOP to opt out\.$/);
  });
});
