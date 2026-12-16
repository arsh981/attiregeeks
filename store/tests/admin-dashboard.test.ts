import { beforeEach, describe, expect, it } from "vitest";
import { db, schema } from "@/db";
import { dashboardStats, dayKey, percentChange } from "@/server/admin-stats";
import { csvCell, customersForAdmin, parseOrderFilters, productsForAdmin, searchOrders, startOfDay } from "@/server/admin-lists";
import { resetDb, seedCatalog } from "./helpers";

// Noon in Toronto on Dec 16 2026 (UTC-5).
const NOW = new Date("2026-12-16T17:00:00Z");
const DAY = 86_400_000;

let n = 0;
async function order(o: { totalCents: number; paidAt: Date; status?: "paid" | "refunded" | "pending"; email?: string; name?: string; currency?: string }) {
  n += 1;
  const [row] = await db
    .insert(schema.orders)
    .values({
      token: `t${n}`,
      email: o.email ?? `c${n}@x.test`,
      shippingAddress: { name: o.name ?? `Cust ${n}`, line1: "1 St", city: "Surrey", postalCode: "V3V", country: "CA" },
      shippingCountry: "CA",
      currency: o.currency ?? "cad",
      subtotalCents: o.totalCents,
      totalCents: o.totalCents,
      paymentStatus: o.status ?? "paid",
      paidAt: o.paidAt,
    })
    .returning();
  return row;
}

describe("admin overview numbers", () => {
  beforeEach(async () => {
    await resetDb();
    process.env.ADMIN_TIMEZONE = "America/Toronto";
  });

  it("buckets sales by the owner's day and leaves out refunds, unpaid and other currencies", async () => {
    const today = await order({ totalCents: 5000, paidAt: new Date("2026-12-16T06:00:00Z") }); // 1am Toronto, today
    await db.insert(schema.orderItems).values({ orderNumber: today.number, fulfillment: "printful", productTitle: "Faith Tee", variantTitle: "M", quantity: 2, unitPriceCents: 2500 });
    await order({ totalCents: 3000, paidAt: new Date("2026-12-16T04:00:00Z") }); // 11pm Toronto, yesterday
    await order({ totalCents: 9999, paidAt: new Date("2026-12-16T10:00:00Z"), status: "refunded" });
    await order({ totalCents: 9999, paidAt: new Date("2026-12-16T10:00:00Z"), currency: "usd" });
    await order({ totalCents: 2000, paidAt: new Date(NOW.getTime() - 40 * DAY) }); // the 30 days before

    const s = await dashboardStats(NOW);
    expect(s.today).toEqual({ revenueCents: 5000, orders: 1, averageCents: 5000 });
    expect(s.week.revenueCents).toBe(8000);
    expect(s.month.orders).toBe(2);
    expect(s.previousMonth.revenueCents).toBe(2000);
    expect(s.series).toHaveLength(30);
    expect(s.series.at(-1)).toEqual({ day: "2026-12-16", revenueCents: 5000, orders: 1 });
    expect(s.series.at(-2)).toEqual({ day: "2026-12-15", revenueCents: 3000, orders: 1 });
    expect(s.topProducts).toEqual([{ title: "Faith Tee", image: null, units: 2, revenueCents: 5000 }]);
    expect(s.recentOrders).toHaveLength(5);
    expect(percentChange(8000, 2000)).toBe(300);
    expect(percentChange(1, 0)).toBeNull();
  });

  it("works out midnight in the owner's time zone", () => {
    expect(startOfDay("2026-12-16", "America/Toronto").toISOString()).toBe("2026-12-16T05:00:00.000Z");
    expect(startOfDay("2026-07-01", "America/Toronto").toISOString()).toBe("2026-07-01T04:00:00.000Z");
    expect(dayKey(new Date("2026-12-16T04:59:00Z"), "America/Toronto")).toBe("2026-12-15");
  });
});

describe("admin lists", () => {
  beforeEach(async () => {
    await resetDb();
    process.env.ADMIN_TIMEZONE = "America/Toronto";
  });

  it("searches orders by number, email or name and filters by tab and dates", async () => {
    const a = await order({ totalCents: 1000, paidAt: new Date("2026-12-10T20:00:00Z"), email: "Sam@X.test", name: "Sam Singh" });
    const b = await order({ totalCents: 2000, paidAt: new Date("2026-12-14T20:00:00Z"), name: "Jo Lee" });
    await order({ totalCents: 3000, paidAt: new Date("2026-12-14T20:00:00Z"), status: "refunded" });
    await db.insert(schema.fulfillments).values([
      { orderNumber: a.number, kind: "manual", status: "pending" },
      { orderNumber: b.number, kind: "printful", status: "shipped" },
    ]);
    const nums = async (p: Record<string, string>) => (await searchOrders(parseOrderFilters(p))).orders.map((o) => o.number).sort();

    expect(await nums({})).toHaveLength(3);
    expect(await nums({ q: "sam@x" })).toEqual([a.number]);
    expect(await nums({ q: "jo lee" })).toEqual([b.number]);
    expect(await nums({ q: `#${b.number}` })).toEqual([b.number]);
    expect(await nums({ tab: "ship" })).toEqual([a.number]);
    expect(await nums({ tab: "shipped" })).toEqual([b.number]);
    expect(await nums({ tab: "refunded" })).toHaveLength(1);
    expect(await nums({ from: "2026-12-12", to: "2026-12-14" })).toHaveLength(2);
    expect(await nums({ to: "2026-12-10" })).toEqual([a.number]);
    expect(parseOrderFilters({ tab: "nope", from: "bad" })).toEqual({ tab: "all", q: undefined, from: undefined, to: undefined });
  });

  it("lists products with price ranges and customers with what they spent", async () => {
    const { tee } = await seedCatalog();
    const products = await productsForAdmin({ show: "shown" });
    expect(products.map((p) => p.handle).sort()).toEqual(["faith-tee", "shilajit"]);
    expect(products.find((p) => p.id === tee.id)).toMatchObject({ variantCount: 2, minCents: 3499, maxCents: 3499 });
    expect((await productsForAdmin({ q: "OLD" })).map((p) => p.handle)).toEqual(["old"]);

    await db.insert(schema.customers).values({ email: "acct@x.test", name: "Acct", googleSub: "g1" });
    await order({ totalCents: 1500, paidAt: NOW, email: "ACCT@x.test" });
    await order({ totalCents: 4000, paidAt: NOW, email: "guest@x.test", name: "Guest Person" });
    await order({ totalCents: 4000, paidAt: NOW, email: "guest@x.test" });
    const rows = await customersForAdmin();
    expect(rows.map((r) => [r.email, r.account, r.orders, r.spentCents])).toEqual([
      ["guest@x.test", null, 2, 8000],
      ["acct@x.test", "google", 1, 1500],
    ]);
    expect((await customersForAdmin("acct")).map((r) => r.email)).toEqual(["acct@x.test"]);
  });

  it("makes CSV cells safe for spreadsheets", () => {
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell("=HYPERLINK(1)")).toBe(`"'=HYPERLINK(1)"`);
    expect(csvCell(null)).toBe('""');
  });
});
