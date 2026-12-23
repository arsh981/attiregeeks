import { beforeEach, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { change, niceMax, parsePeriod, trend } from "@/lib/business-reports";
import { allBusinessReports, businessReport } from "@/server/business-reports";
import { upsertCustomer } from "@/server/customers";
import { recordInStoreSale, redeemRewardInStore } from "@/server/orders";
import { listBusinesses } from "@/server/platform";

let org: typeof schema.organizations.$inferSelect;
let loc: typeof schema.locations.$inferSelect;
let customerId: string;

async function makeOrg() {
  const [o] = await db
    .insert(schema.organizations)
    .values({ name: "Report Cafe", slug: `r-${randomUUID()}`, pointsPerDollar: 10, rewardThreshold: 100, rewardValueCents: 500, currency: "cad" })
    .returning();
  const [l] = await db.insert(schema.locations).values({ orgId: o.id, name: "Main", slug: "main" }).returning();
  const c = await upsertCustomer(db, o.id, { phone: "6045550122" });
  return { o, l, c: c.id };
}

beforeEach(async () => {
  const m = await makeOrg();
  org = m.o;
  loc = m.l;
  customerId = m.c;
});

const sale = async (amountCents: number, daysAgo = 0) => {
  const { order } = await recordInStoreSale({ orgId: org.id, locationId: loc.id, amountCents, customer: { id: customerId } });
  if (daysAgo) {
    const createdAt = sql`now() - make_interval(days => ${daysAgo})`;
    await db.update(schema.orders).set({ createdAt }).where(eq(schema.orders.id, order.id));
    await db.update(schema.pointsTransactions).set({ createdAt }).where(eq(schema.pointsTransactions.orderId, order.id));
  }
  return order;
};

describe("business reports", () => {
  it("splits this period from the one before, and the bars add up to the totals", async () => {
    await sale(2000);
    await sale(1000, 3);
    await sale(500, 10); // the 7 days before
    await sale(9900, 20); // outside both
    await redeemRewardInStore({ orgId: org.id, locationId: loc.id, customerId });
    await db.insert(schema.reviews).values([4, 5].map((rating) => ({ orgId: org.id, source: "google" as const, rating })));

    const r = await businessReport(org.id, "7d");
    expect(r.now).toEqual({ orders: 2, salesCents: 3000, newCustomers: 1, pointsGiven: 300, rewardsUsed: 1, reviews: 2, rating: 4.5 });
    expect(r.before).toMatchObject({ orders: 1, salesCents: 500, newCustomers: 0, pointsGiven: 50, rating: null });
    expect(r.buckets).toHaveLength(7);
    expect(r.buckets[6]).toMatchObject({ orders: 1, salesCents: 2000, newCustomers: 1, pointsGiven: 200, rewardsUsed: 1 });
    expect(r.buckets[3]).toMatchObject({ orders: 1, salesCents: 1000 });
    expect(r.locations).toMatchObject([{ name: "Main", orders: 2, online: 0, salesCents: 3000 }]);
    expect(r.totalCustomers).toBe(1);

    const all = (await allBusinessReports("7d")).get(org.id)!;
    expect(all.now).toEqual(r.now);
    expect(all.before).toEqual(r.before);
  });

  it("groups long periods into weeks", async () => {
    await sale(1000, 1);
    await sale(1000, 6);
    await sale(1000, 7);
    for (const [key, n] of [["12w", 12], ["52w", 52]] as const) {
      const { buckets } = await businessReport(org.id, key);
      expect(buckets).toHaveLength(n);
      expect(buckets.slice(-2).map((b) => b.orders)).toEqual([1, 2]);
    }
  });

  it("leaves out cancelled, unpaid online and refunded orders", async () => {
    const [cancelled, pending, refunded] = [await sale(1000), await sale(1000), await sale(1000)];
    await sale(700);
    await db.update(schema.orders).set({ status: "cancelled" }).where(eq(schema.orders.id, cancelled.id));
    await db.update(schema.orders).set({ paymentStatus: "pending" }).where(eq(schema.orders.id, pending.id));
    await db.update(schema.orders).set({ paymentStatus: "refunded" }).where(eq(schema.orders.id, refunded.id));
    const r = await businessReport(org.id, "30d");
    expect(r.now).toMatchObject({ orders: 1, salesCents: 700 });
    expect(r.locations[0]).toMatchObject({ orders: 1, salesCents: 700 });
  });

  it("keeps businesses apart and includes ones with nothing yet", async () => {
    await sale(1000);
    const other = await makeOrg();
    const all = await allBusinessReports("30d");
    expect(all.get(org.id)!.now.orders).toBe(1);
    expect(all.get(other.o.id)!.now).toMatchObject({ orders: 0, salesCents: 0, newCustomers: 1 });
    expect((await businessReport(other.o.id, "30d")).now.orders).toBe(0);
  });

  it("looks up one business", async () => {
    await sale(1000);
    expect(await listBusinesses(org.id)).toMatchObject([{ id: org.id, currency: "cad", hasOrders: true }]);
    expect(await listBusinesses(randomUUID())).toEqual([]);
  });

  it("describes trends", () => {
    expect([trend(0, 0), trend(0, 4), trend(3, 0), trend(11, 10), trend(105, 100), trend(9, 10)]).toEqual([
      "none", "quiet", "started", "growing", "steady", "slowing",
    ]);
    expect([change(5, 0), change(15, 10), change(0, 10)]).toEqual([null, 50, -100]);
    expect([niceMax(0), niceMax(3), niceMax(20), niceMax(21), niceMax(730)]).toEqual([1, 3, 20, 30, 800]);
    expect([parsePeriod("7d"), parsePeriod("toString"), parsePeriod(undefined)]).toEqual(["7d", "30d", "30d"]);
  });
});
