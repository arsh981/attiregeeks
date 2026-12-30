import { beforeEach, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import type { AuthContext } from "@/lib/auth";
import { applyCloverOrder } from "@/server/clover";
import { cleanRange, currentDay, monthBack, parseDay, salesByDay, salesReport } from "@/server/daily-sales";
import { getOverview } from "@/server/queries";

type Loc = typeof schema.locations.$inferSelect;
let org: typeof schema.organizations.$inferSelect;
let a: Loc;
let b: Loc;

beforeEach(async () => {
  [org] = await db.insert(schema.organizations).values({ name: "Chain", slug: `d-${randomUUID()}`, plan: "active" }).returning();
  [a] = await db.insert(schema.locations).values({ orgId: org.id, name: "Alpha", slug: "alpha" }).returning();
  [b] = await db.insert(schema.locations).values({ orgId: org.id, name: "Beta", slug: "beta", isFranchise: true, timeZone: "America/Toronto" }).returning();
});

const order = (loc: Loc, at: string, cents: number, more: Partial<typeof schema.orders.$inferInsert> = {}) =>
  db.insert(schema.orders).values({ orgId: org.id, locationId: loc.id, channel: "in_store", status: "completed", subtotalCents: cents, totalCents: cents, createdAt: new Date(at), ...more });
const clover = (id: string, earnableCents: number, phone?: string) =>
  applyCloverOrder({ conn: { orgId: org.id, locationId: a.id, merchantId: `M-${org.id}` }, cloverOrderId: id, earnableCents, contact: phone ? { name: "Pat", phone, email: null } : null });

describe("parseDay", () => {
  it("takes real dates only", () => {
    expect(parseDay("2026-02-28")).toBe("2026-02-28");
    for (const bad of ["2026-02-30", "2026-13-01", "2026-2-3", "", undefined, ["2026-02-28"]]) expect(parseDay(bad)).toBeNull();
  });
});

const dailySales = (orgId: string, stores: Loc[], day: string | null, locationId?: string) => salesReport(orgId, stores, { from: day, to: day }, locationId);

describe("cleanRange", () => {
  const today = "2026-12-29";
  it("puts dates in order, stops at today and limits the length", () => {
    expect(cleanRange(null, null, today)).toEqual({ from: today, to: today, shortened: false });
    expect(cleanRange("2026-12-20", "2026-12-10", today)).toEqual({ from: "2026-12-10", to: "2026-12-20", shortened: false });
    expect(cleanRange("2026-12-20", "2027-02-01", today)).toMatchObject({ from: "2026-12-20", to: today });
    expect(cleanRange("2027-01-05", "2027-02-01", today)).toMatchObject({ from: today, to: today });
    expect(cleanRange("2020-01-01", today, today)).toEqual({ from: "2025-12-29", to: today, shortened: true });
  });
  it("goes back one calendar month", () => {
    expect(["2026-12-29", "2026-03-31", "2026-01-15", "2026-05-31"].map(monthBack)).toEqual(["2026-11-30", "2026-03-01", "2025-12-16", "2026-05-01"]);
  });
});

describe("daily sales", () => {
  it("puts a sale on the day it was at that store", async () => {
    // 05:30 UTC in July: 10:30 PM the day before in Vancouver, 1:30 AM in Toronto.
    await order(a, "2026-07-10T05:30:00Z", 10_00);
    await order(b, "2026-07-10T05:30:00Z", 20_00);
    const rows = await salesByDay(org.id, "2026-07-01", "2026-07-31");
    expect(rows.map((r) => [r.locationId, r.day]).sort()).toEqual([[a.id, "2026-07-09"], [b.id, "2026-07-10"]].sort());
    const r = await dailySales(org.id, [a, b], "2026-07-09");
    expect(r.stores.map((s) => [s.name, s.salesCents])).toEqual([["Alpha", 1000], ["Beta", 0]]);
    expect(r.rows).toHaveLength(30);
    expect(r.rows.at(-1)).toMatchObject({ from: "2026-07-09", salesCents: 1000 });
  });

  it("splits by type, leaves out what isn't a sale, and compares with a week before", async () => {
    const noon = "2026-07-10T19:00:00Z";
    await order(a, noon, 10_00);
    await order(a, noon, 10_00, { channel: "online", totalCents: 17_50, taxCents: 50, tipCents: 200, deliveryFeeCents: 500, paymentMethod: "card", paymentStatus: "paid" });
    await order(a, noon, 99_00, { status: "cancelled" });
    for (const paymentStatus of ["pending", "failed", "refunded"] as const) await order(a, noon, 99_00, { paymentStatus });
    await order(a, noon, 0, { notes: "Clover POS" });
    await order(b, "2026-07-03T19:00:00Z", 5_00);
    const r = await dailySales(org.id, [a, b], "2026-07-10");
    expect(r.total).toEqual({ sales: 2, salesCents: 2750, taxCents: 50, tipCents: 200, deliveryCents: 500, discountCents: 0 });
    expect([r.bySource.in_store.salesCents, r.bySource.online.salesCents, r.bySource.clover.salesCents]).toEqual([1000, 1750, 0]);
    expect(r.before).toMatchObject({ sales: 1, salesCents: 500 });
  });

  it("adds up a range with both end days, and compares with the same number of days before", async () => {
    for (const [d, cents] of [["02", 1_00], ["03", 2_00], ["09", 4_00], ["10", 8_00], ["16", 16_00], ["17", 32_00]] as const) await order(a, `2026-07-${d}T19:00:00Z`, cents);
    const r = await salesReport(org.id, [a, b], { from: "2026-07-10", to: "2026-07-16" });
    expect(r.total).toMatchObject({ sales: 2, salesCents: 2400 });
    expect(r.before).toMatchObject({ from: "2026-07-03", to: "2026-07-09", salesCents: 600 });
    expect(r.rows.map((x) => x.salesCents)).toEqual([800, 0, 0, 0, 0, 0, 1600]);
  });

  it("groups a long range into weeks that add up to the total", async () => {
    await order(a, "2026-04-01T19:00:00Z", 1_00);
    await order(a, "2026-07-10T19:00:00Z", 2_00);
    const r = await salesReport(org.id, [a, b], { from: "2026-04-01", to: "2026-07-10" });
    expect(r.weekly).toBe(true);
    expect(r.rows).toHaveLength(15);
    expect(r.rows.at(-1)).toMatchObject({ from: "2026-07-08", to: "2026-07-10", salesCents: 200 });
    expect(r.rows.reduce((s, x) => s + x.salesCents, 0)).toBe(r.total.salesCents);
  });

  it("counts each Clover sale once, with or without a customer, and follows refunds", async () => {
    await clover("with", 20_00, "6045550101");
    await clover("without", 30_00);
    await clover("unpaid", 0);
    const get = async () => {
      const r = await dailySales(org.id, [a, b], null);
      return [r.bySource.in_store, r.bySource.clover].map((s) => [s.sales, s.salesCents]);
    };
    expect(await get()).toEqual([[1, 2000], [1, 3000]]);
    // Staff attach the customer afterwards: it moves over instead of counting twice.
    await clover("without", 30_00, "6045550101");
    expect(await get()).toEqual([[2, 5000], [0, 0]]);
    await clover("with", 0, "6045550101");
    expect(await get()).toEqual([[1, 3000], [0, 0]]);
  });

  it("shows one store only its own sales, and never another business's", async () => {
    await order(a, "2026-07-10T19:00:00Z", 10_00);
    await order(b, "2026-07-10T19:00:00Z", 20_00);
    const mine = await dailySales(org.id, [b], "2026-07-10", b.id);
    expect(mine.total.salesCents).toBe(2000);
    expect(mine.stores.map((s) => s.name)).toEqual(["Beta"]);
    const [other] = await db.insert(schema.organizations).values({ name: "Other", slug: `d-${randomUUID()}` }).returning();
    expect(await salesByDay(other.id, "2026-07-01", "2026-07-31")).toEqual([]);
    expect(await salesByDay(other.id, "2026-07-01", "2026-07-31", a.id)).toEqual([]);
  });

  it("falls back to today for a future or missing day, and the overview shows the same total", async () => {
    await db.update(schema.locations).set({ timeZone: "America/Vancouver" }).where(eq(schema.locations.id, b.id));
    const today = await currentDay(org.id);
    const [{ d }] = await db.execute<{ d: string }>(sql`select to_char(now() at time zone 'America/Vancouver', 'YYYY-MM-DD') as d`);
    expect(today).toBe(d);
    await order(a, new Date().toISOString(), 12_00);
    const r = await dailySales(org.id, [a, b], "2099-01-01");
    expect(r.to).toBe(today);
    const auth = { org, locationScope: null } as unknown as AuthContext;
    expect((await getOverview(auth)).today).toEqual(r.total);
    expect((await getOverview({ ...auth, locationScope: b.id })).today.sales).toBe(0);
  });
});
