import { beforeEach, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { applyPoints, upsertCustomer } from "@/server/customers";
import { applyCloverOrder } from "@/server/clover";
import { placeOrder, recordInStoreSale, redeemRewardInStore, setOrderStatus } from "@/server/orders";
import { currentMonth, fundReport, parseMonth, shiftMonth } from "@/server/rewards-fund";

let org: typeof schema.organizations.$inferSelect;
let a: typeof schema.locations.$inferSelect;
let b: typeof schema.locations.$inferSelect;
let customerId: string;
let month: string;

beforeEach(async () => {
  [org] = await db
    .insert(schema.organizations)
    .values({ name: "Fund Cafe", slug: `f-${randomUUID()}`, pointsPerDollar: 10, rewardThreshold: 10_000, rewardValueCents: 500 })
    .returning();
  [a] = await db.insert(schema.locations).values({ orgId: org.id, name: "A", slug: "a" }).returning();
  [b] = await db.insert(schema.locations).values({ orgId: org.id, name: "B", slug: "b", isFranchise: true }).returning();
  customerId = (await upsertCustomer(db, org.id, { phone: "6045550111" })).id;
  month = await currentMonth();
});

const report = async (loc?: string) => {
  const rows = await fundReport(org.id, month, loc);
  return { rows, a: rows.find((r) => r.locationId === a.id)!, b: rows.find((r) => r.locationId === b.id)!, brand: rows.find((r) => !r.locationId) };
};
const sale = (locationId: string, amountCents: number) => recordInStoreSale({ orgId: org.id, locationId, amountCents, customer: { id: customerId } });
const setLevel = (rewardThreshold: number, rewardValueCents: number) =>
  db.update(schema.organizations).set({ rewardThreshold, rewardValueCents }).where(eq(schema.organizations.id, org.id));

describe("rewards fund", () => {
  it("earn at A, redeem at B: A pays what B gets back", async () => {
    await sale(a.id, 1000_00);
    await redeemRewardInStore({ orgId: org.id, locationId: b.id, customerId });
    const r = await report();
    expect(r.a).toMatchObject({ pointsGiven: 10_000, givenCents: 500, netCents: 500, estimated: 0 });
    expect(r.b).toMatchObject({ pointsUsed: 10_000, usedCents: 500, netCents: -500, isFranchise: true });
    expect(r.brand).toBeUndefined();
  });

  it("keeps fractions of a cent until the end", async () => {
    for (let i = 0; i < 20; i++) await sale(a.id, 100); // 10 points = 0.5 cents each
    expect((await report()).a.givenCents).toBe(10);
  });

  it("doesn't change past amounts when the reward level changes", async () => {
    await sale(a.id, 1000_00);
    await setLevel(1000, 1000);
    expect((await report()).a.netCents).toBe(500);
  });

  it("pays back the real discount for higher levels, and the points value for free items", async () => {
    await sale(a.id, 4000_00);
    const [big] = await db.insert(schema.rewards).values({ orgId: org.id, name: "$12 off", pointsCost: 20_000, valueCents: 1200 }).returning();
    const [item] = await db.insert(schema.rewards).values({ orgId: org.id, name: "Free coffee", pointsCost: 4000 }).returning();
    await redeemRewardInStore({ orgId: org.id, locationId: b.id, customerId, rewardId: big.id });
    await redeemRewardInStore({ orgId: org.id, locationId: b.id, customerId, rewardId: item.id });
    expect((await report()).b.usedCents).toBe(1200 + 200);
  });

  it("cancelling an online order with a reward leaves the store owing nothing", async () => {
    await sale(a.id, 1000_00);
    const [m] = await db.insert(schema.menuItems).values({ orgId: org.id, name: "Snack", priceCents: 300 }).returning();
    const o = await placeOrder({
      orgId: org.id,
      locationId: b.id,
      channel: "online",
      items: [{ menuItemId: m.id, quantity: 1 }],
      customer: { phone: "6045550111" },
      redeemReward: true,
    });
    expect((await report()).b.usedCents).toBe(300); // the discount is capped at the order
    await setLevel(1000, 1000);
    await setOrderStatus(org.id, o.id, "cancelled");
    expect((await report()).b.netCents).toBe(0);
  });

  it("a Clover refund takes back what the points were worth when given", async () => {
    const conn = { orgId: org.id, locationId: b.id, merchantId: randomUUID() };
    const order = { conn, cloverOrderId: "O1", contact: { name: null, phone: "6045550111", email: null } };
    await applyCloverOrder({ ...order, earnableCents: 200_00 });
    await setLevel(1000, 1000);
    await applyCloverOrder({ ...order, earnableCents: 0 });
    expect((await report()).b).toMatchObject({ givenCents: 100, adjustCents: -100, netCents: 0 });
  });

  it("puts points without a store on the brand, and hides them and other stores from a store login", async () => {
    await db.transaction((tx) => applyPoints(tx, { orgId: org.id, customerId, points: 2000, type: "bonus" }));
    await sale(a.id, 100_00);
    expect((await report()).brand).toMatchObject({ pointsGiven: 2000, netCents: 100 });
    expect((await report(b.id)).rows.map((r) => r.name)).toEqual(["B"]);
  });

  it("estimates older rows, and splits months in the business time zone", async () => {
    await sale(a.id, 1000_00);
    await db
      .update(schema.pointsTransactions)
      .set({ valueCents: null, createdAt: sql`'2026-03-01T07:59:00Z'` }) // still 28 Feb in Vancouver
      .where(eq(schema.pointsTransactions.orgId, org.id));
    expect((await fundReport(org.id, "2026-02"))[0]).toMatchObject({ netCents: 500, estimated: 1 });
    expect((await fundReport(org.id, "2026-03"))[0].netCents).toBe(0);
  });

  it("reads and shifts months", () => {
    expect(parseMonth("2026-13")).toBeNull();
    expect(parseMonth(["2026-12"])).toBeNull();
    expect(shiftMonth("2026-12", 1)).toBe("2027-01");
    expect(shiftMonth("2026-01", -1)).toBe("2025-12");
  });
});
