import { beforeEach, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import type { AuthContext } from "@/lib/auth";
import { applyCloverOrder } from "@/server/clover";
import { currentDay, dailySales, parseDay, salesByDay } from "@/server/daily-sales";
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

describe("daily sales", () => {
  it("puts a sale on the day it was at that store", async () => {
    // 05:30 UTC in July: 10:30 PM the day before in Vancouver, 1:30 AM in Toronto.
    await order(a, "2026-07-10T05:30:00Z", 10_00);
    await order(b, "2026-07-10T05:30:00Z", 20_00);
    const rows = await salesByDay(org.id, "2026-07-01", "2026-07-31");
    expect(rows.map((r) => [r.locationId, r.day]).sort()).toEqual([[a.id, "2026-07-09"], [b.id, "2026-07-10"]].sort());
    const r = await dailySales(org.id, [a, b], "2026-07-09");
    expect(r.stores.map((s) => [s.name, s.salesCents])).toEqual([["Alpha", 1000], ["Beta", 0]]);
    expect(r.days).toHaveLength(30);
    expect(r.days.at(-1)).toMatchObject({ day: "2026-07-09", salesCents: 1000 });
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
    expect(r.weekBefore).toMatchObject({ sales: 1, salesCents: 500 });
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
    expect(r.day).toBe(today);
    const auth = { org, locationScope: null } as unknown as AuthContext;
    expect((await getOverview(auth)).today).toEqual(r.total);
    expect((await getOverview({ ...auth, locationScope: b.id })).today.sales).toBe(0);
  });
});
