import { beforeEach, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { normalizeReceiptNo } from "@/lib/receipt";
import { upsertCustomer } from "@/server/customers";
import { placeOrder, setOrderStatus } from "@/server/orders";
import {
  activityTotals,
  adjustPointsByHand,
  approveSale,
  declineSale,
  isDuplicate,
  listActivity,
  pendingSales,
  staffPurchase,
  staffVisit,
  takeBackPoints,
  type Actor,
  type Decider,
} from "@/server/staff";

const PHOTO = "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQ==";
let org: typeof schema.organizations.$inferSelect;
let loc: typeof schema.locations.$inferSelect;
let loc2: typeof schema.locations.$inferSelect;
let staff: Actor;
let manager: Actor;
let boss: Decider;
let customer: string;
let n = 0;

const addUser = async (role: "staff" | "manager") => {
  const [u] = await db.insert(schema.users).values({ email: `${randomUUID()}@x.test`, name: role, passwordHash: "x" }).returning();
  await db.insert(schema.memberships).values({ userId: u!.id, orgId: org.id, role });
  return u!;
};
const cust = async (id = customer) => (await db.select().from(schema.customers).where(eq(schema.customers.id, id)))[0]!;
const set = (v: Partial<typeof schema.organizations.$inferInsert>) => db.update(schema.organizations).set(v).where(eq(schema.organizations.id, org.id));
/** A complete, small sale with a fresh receipt. */
const sale = (over: Partial<Parameters<typeof staffPurchase>[1]> = {}, by = staff) =>
  staffPurchase(by, { customerId: customer, amountCents: 1000, receipt: PHOTO, receiptNo: `R${++n}`, ...over });

beforeEach(async () => {
  [org] = await db.insert(schema.organizations).values({ name: "Safe Cafe", slug: `p-${randomUUID()}` }).returning();
  [loc] = await db.insert(schema.locations).values({ orgId: org.id, name: "Main", slug: "main" }).returning();
  [loc2] = await db.insert(schema.locations).values({ orgId: org.id, name: "Kits", slug: "kits" }).returning();
  const [s, m] = [await addUser("staff"), await addUser("manager")];
  staff = { orgId: org.id, userId: s.id, locationId: loc.id };
  manager = { orgId: org.id, userId: m.id, locationId: loc.id, isManager: true };
  boss = { orgId: org.id, userId: m.id, locationScope: null };
  customer = (await upsertCustomer(db, org.id, { phone: "6045550100", name: "Ann" })).id;
});

describe("proof of sale", () => {
  it("treats different spellings of a receipt number as one", () => {
    expect(normalizeReceiptNo(" #00-1042 ")).toBe("1042");
    expect(normalizeReceiptNo("a-17")).toBe("A17");
    expect(normalizeReceiptNo("none")).toBeNull();
    expect(normalizeReceiptNo("")).toBeNull();
  });

  it("is on for a new business: staff need the receipt number and photo", async () => {
    await expect(sale({ receiptNo: null })).rejects.toThrow(/receipt number/);
    await expect(sale({ receipt: null })).rejects.toThrow(/photo/);
    expect((await cust()).pointsBalance).toBe(0);
    expect(await sale()).toEqual({ points: 100, amountCents: 1000 });
    expect((await cust()).pointsBalance).toBe(100);
  });

  it("claiming to be on the dashboard doesn't get staff out of the photo", async () => {
    await expect(sale({ receipt: null, atDesk: true })).rejects.toThrow(/photo/);
    expect(await sale({ receipt: null, atDesk: true }, manager)).toMatchObject({ points: 100 });
  });

  it("gives points for a receipt once, for any customer and even at the same moment", async () => {
    const other = (await upsertCustomer(db, org.id, { phone: "6045550101" })).id;
    const both = await Promise.allSettled([sale({ receiptNo: "1042" }), sale({ receiptNo: "#1042", customerId: other })]);
    expect(both.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    await expect(sale({ receiptNo: "01042" }, manager)).rejects.toThrow(/already used/);
    expect((await cust()).pointsBalance + (await cust(other)).pointsBalance).toBe(100);
  });

  it("holds a receipt number that was used on another day or at another location", async () => {
    await sale({ receiptNo: "7" });
    expect(await sale({ receiptNo: "7" }, { ...staff, locationId: loc2.id })).toMatchObject({ points: 0, held: "Receipt number used before" });
    await db.update(schema.staffActions).set({ createdAt: new Date(Date.now() - 3 * 86400_000) }).where(eq(schema.staffActions.orgId, org.id));
    expect(await sale({ receiptNo: "7" })).toMatchObject({ held: "Receipt number used before" });
  });

  it("only managers give check-in points", async () => {
    await expect(staffVisit(staff, { customerId: customer })).rejects.toThrow(/Only managers/);
    expect(await staffVisit(manager, { customerId: customer })).toEqual({ points: 50 });
  });
});

describe("waiting for a manager", () => {
  it("holds a big sale, then gives the points once when approved", async () => {
    expect(await sale({ amountCents: 100_00 })).not.toHaveProperty("held");
    expect(await sale({ amountCents: 100_01, receiptNo: "B2" })).toMatchObject({ points: 0, held: "Over $100.00" });
    expect((await cust()).pointsBalance).toBe(1000);
    expect((await activityTotals({ orgId: org.id })).salesCents).toBe(100_00);
    const [w] = await pendingSales(org.id);
    expect(w).toMatchObject({ receiptNo: "B2", hasReceipt: true, staffName: "staff" });
    const twice = await Promise.allSettled([approveSale(boss, w!.id), approveSale(boss, w!.id)]);
    expect(twice.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect((await cust()).pointsBalance).toBe(2000);
    expect(await pendingSales(org.id)).toHaveLength(0);
  });

  it("gives nothing when declined, and the same receipt can be entered again", async () => {
    await sale({ amountCents: 500_00, receiptNo: "C1" });
    const [w] = await pendingSales(org.id);
    await declineSale(boss, w!.id);
    await expect(approveSale(boss, w!.id)).rejects.toThrow(/already decided/);
    expect((await cust()).pointsBalance).toBe(0);
    expect(await sale({ amountCents: 50_00, receiptNo: "C1" })).toMatchObject({ points: 500 });
  });

  it("holds every sale at 0, and none by amount when blank", async () => {
    await set({ approvalOverCents: 0 });
    expect(await sale()).toMatchObject({ held: "Every sale needs an OK" });
    await set({ approvalOverCents: null });
    expect(await sale({ amountCents: 4000_00 })).not.toHaveProperty("held");
  });

  it("holds the 4th sale for one customer in a day, but not for managers", async () => {
    for (let i = 0; i < 3; i++) expect(await sale()).not.toHaveProperty("held");
    expect(await sale()).toMatchObject({ held: "Sale 4 for this customer in 24 hours" });
    expect(await sale({ amountCents: 900_00 }, manager)).toMatchObject({ points: 9000 });
  });

  it("holds sales on a team member's own card, and where Clover adds points already", async () => {
    const [u] = await db.select().from(schema.users).where(eq(schema.users.id, staff.userId!));
    const own = (await upsertCustomer(db, org.id, { email: u!.email })).id;
    expect(await sale({ customerId: own })).toMatchObject({ held: "Team member's own card" });
    await db.insert(schema.cloverConnections).values({ orgId: org.id, locationId: loc.id, merchantId: randomUUID(), accessToken: "x" });
    expect(await sale()).toMatchObject({ held: "Clover adds points here by itself" });
  });

  it("keeps an offline sale without proof for a manager, and counts a repeat sync once", async () => {
    const ref = randomUUID();
    const scan = { receipt: null, receiptNo: null, offline: true, clientRef: ref, at: new Date().toISOString() };
    expect(await sale(scan)).toMatchObject({ held: "No receipt number · No receipt photo" });
    expect(isDuplicate(await sale(scan))).toBe(true);
    // A full one that synced but whose answer got lost is a repeat, not a reused receipt.
    const full = { offline: true, clientRef: randomUUID(), receiptNo: "D9" };
    await sale(full);
    expect(isDuplicate(await sale(full))).toBe(true);
    expect((await cust()).pointsBalance).toBe(100);
  });

  it("a manager of one location can't decide for another, nor can another business", async () => {
    await sale({ amountCents: 500_00 });
    const [w] = await pendingSales(org.id);
    await expect(approveSale({ ...boss, locationScope: loc2.id }, w!.id)).rejects.toThrow(/access/);
    await expect(approveSale({ ...boss, orgId: randomUUID() }, w!.id)).rejects.toThrow(/isn't there/);
    expect(await pendingSales(org.id, loc2.id)).toHaveLength(0);
  });
});

describe("undoing and changing points", () => {
  it("takes back a purchase once, never below 0", async () => {
    await sale({ amountCents: 50_00 });
    const [a] = await listActivity({ orgId: org.id });
    await db.update(schema.customers).set({ pointsBalance: 300 }).where(eq(schema.customers.id, customer));
    expect(await takeBackPoints(boss, a!.id)).toBe(300);
    expect(await cust()).toMatchObject({ pointsBalance: 0, lifetimePoints: 0, totalSpentCents: 0, visitCount: 0 });
    await expect(takeBackPoints(boss, a!.id)).rejects.toThrow(/can't be taken back/);
    expect((await activityTotals({ orgId: org.id })).pointsGiven).toBe(0);
  });

  it("takes back a check-in", async () => {
    await staffVisit(manager, { customerId: customer });
    const [a] = await listActivity({ orgId: org.id });
    expect(await takeBackPoints(boss, a!.id)).toBe(50);
    expect(await cust()).toMatchObject({ pointsBalance: 0, visitCount: 0 });
  });

  it("needs a reason for points changed by hand, and logs who did it", async () => {
    await expect(adjustPointsByHand(boss, { customerId: customer, points: 500, note: " " })).rejects.toThrow(/reason/);
    await adjustPointsByHand(boss, { customerId: customer, points: 500, note: "Wrong order" });
    expect((await listActivity({ orgId: org.id }))[0]).toMatchObject({ action: "adjust", points: 500, note: "Wrong order", staffName: "manager" });
  });
});

describe("pay at pickup orders", () => {
  it("earn points when picked up, not when placed", async () => {
    const [item] = await db.insert(schema.menuItems).values({ orgId: org.id, name: "Tee", priceCents: 2000 }).returning();
    const order = () =>
      placeOrder({ orgId: org.id, locationId: loc.id, channel: "online", items: [{ menuItemId: item!.id, quantity: 1 }], customer: { phone: "6045550100" } });
    const o = await order();
    expect((await cust()).pointsBalance).toBe(0);
    await setOrderStatus(org.id, o.id, "completed");
    await setOrderStatus(org.id, o.id, "ready");
    await setOrderStatus(org.id, o.id, "completed");
    expect(await cust()).toMatchObject({ pointsBalance: 200, visitCount: 1 });
    await setOrderStatus(org.id, (await order()).id, "cancelled");
    expect((await cust()).pointsBalance).toBe(200);
    await setOrderStatus(org.id, o.id, "cancelled");
    expect((await cust()).pointsBalance).toBe(0);
  });
});
