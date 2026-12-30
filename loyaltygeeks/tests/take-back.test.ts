import { beforeEach, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { upsertCustomer } from "@/server/customers";
import { recordInStoreSale } from "@/server/orders";
import { activityByStaff, activityTotals, listActivity, staffPurchase, staffRedeem, staffVisit, takeBackPoints, takenBackMessage, type Actor, type Decider } from "@/server/staff";

let org: typeof schema.organizations.$inferSelect;
let loc: typeof schema.locations.$inferSelect;
let loc2: typeof schema.locations.$inferSelect;
let staff: Actor;
let boss: Decider;
let customer: string;

const cust = async () => (await db.select().from(schema.customers).where(eq(schema.customers.id, customer)))[0]!;
const last = async () => (await listActivity({ orgId: org.id }))[0]!;

beforeEach(async () => {
  [org] = await db.insert(schema.organizations).values({ name: "Oops Cafe", slug: `t-${randomUUID()}` }).returning();
  [loc] = await db.insert(schema.locations).values({ orgId: org.id, name: "Main", slug: "main" }).returning();
  [loc2] = await db.insert(schema.locations).values({ orgId: org.id, name: "Kits", slug: "kits" }).returning();
  const [u] = await db.insert(schema.users).values({ email: `${randomUUID()}@x.test`, name: "Mo", passwordHash: "x" }).returning();
  await db.insert(schema.memberships).values({ userId: u!.id, orgId: org.id, role: "manager" });
  staff = { orgId: org.id, userId: u!.id, locationId: loc.id };
  boss = { orgId: org.id, userId: u!.id, locationScope: null };
  customer = (await upsertCustomer(db, org.id, { phone: "6045550100", name: "Ann" })).id;
});

describe("taking points back", () => {
  it("undoes only the mistaken purchase, once", async () => {
    await staffPurchase(staff, { customerId: customer, amountCents: 20_00 });
    const good = await cust();
    await staffPurchase(staff, { customerId: customer, amountCents: 50_00 });
    const a = await last();
    expect(await takeBackPoints(boss, { actionId: a.id })).toEqual({ taken: a.points, short: 0 });
    const { pointsBalance, lifetimePoints, totalSpentCents, visitCount } = good;
    expect(await cust()).toMatchObject({ pointsBalance, lifetimePoints, totalSpentCents, visitCount });
    await expect(takeBackPoints(boss, { actionId: a.id })).rejects.toThrow(/already taken back/);
    expect(await activityTotals({ orgId: org.id })).toMatchObject({ pointsGiven: pointsBalance, salesCents: 20_00, purchases: 1 });
    expect((await activityByStaff({ orgId: org.id }))[0]).toMatchObject({ salesCents: 20_00 });
    const [row] = await db.select().from(schema.staffActions).where(eq(schema.staffActions.id, a.id));
    expect(row).toMatchObject({ status: "reversed", decidedBy: boss.userId });
    expect(row!.decidedAt).not.toBeNull();
  });

  it("works once when pressed twice at the same moment", async () => {
    await staffPurchase(staff, { customerId: customer, amountCents: 20_00 });
    await staffPurchase(staff, { customerId: customer, amountCents: 20_00 });
    const a = await last();
    const r = await Promise.allSettled([takeBackPoints(boss, { actionId: a.id }), takeBackPoints(boss, { orderId: a.orderId! })]);
    expect(r.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    expect((await cust()).pointsBalance).toBe(a.points);
  });

  it("never goes below 0 and says how many were already spent", async () => {
    await staffPurchase(staff, { customerId: customer, amountCents: 50_00 });
    const a = await last();
    await db.update(schema.customers).set({ pointsBalance: 300 }).where(eq(schema.customers.id, customer));
    const r = await takeBackPoints(boss, { actionId: a.id });
    expect(r).toEqual({ taken: 300, short: a.points - 300 });
    expect(takenBackMessage(r)).toMatch(/300 points taken back\. The other .* already spent/);
    expect((await cust()).pointsBalance).toBe(0);
  });

  it("undoes a check-in, and the customer can check in again", async () => {
    await staffVisit(staff, { customerId: customer });
    const a = await last();
    expect((await takeBackPoints(boss, { actionId: a.id })).taken).toBe(a.points);
    expect(await cust()).toMatchObject({ pointsBalance: 0, lifetimePoints: 0, visitCount: 0 });
    await staffVisit(staff, { customerId: customer });
    expect((await cust()).visitCount).toBe(1);
  });

  it("undoes a purchase typed in on the dashboard, by its order", async () => {
    const { order } = await recordInStoreSale({ orgId: org.id, locationId: loc.id, customer: { id: customer }, amountCents: 30_00 });
    await takeBackPoints(boss, { orderId: order.id });
    expect(await cust()).toMatchObject({ pointsBalance: 0, totalSpentCents: 0, visitCount: 0 });
    await expect(takeBackPoints(boss, { orderId: order.id })).rejects.toThrow();
  });

  it("refuses other locations, other businesses, rewards and Clover sales", async () => {
    await staffPurchase(staff, { customerId: customer, amountCents: 200_00 });
    const a = await last();
    await expect(takeBackPoints({ ...boss, locationScope: loc2.id }, { actionId: a.id })).rejects.toThrow(/access/);
    await expect(takeBackPoints({ ...boss, orgId: randomUUID() }, { actionId: a.id })).rejects.toThrow(/isn't there/);
    await expect(takeBackPoints({ ...boss, orgId: randomUUID() }, { orderId: a.orderId! })).rejects.toThrow(/isn't there/);
    await db.insert(schema.cloverOrders).values({ orgId: org.id, locationId: loc.id, cloverOrderId: randomUUID(), merchantId: "M", orderId: a.orderId });
    await expect(takeBackPoints(boss, { actionId: a.id })).rejects.toThrow(/Clover/);
    expect((await cust()).pointsBalance).toBe(a.points);
    await db.update(schema.customers).set({ pointsBalance: 50_000 }).where(eq(schema.customers.id, customer));
    await staffRedeem(staff, { customerId: customer });
    await expect(takeBackPoints(boss, { actionId: (await last()).id })).rejects.toThrow(/Only purchases/);
  });
});
