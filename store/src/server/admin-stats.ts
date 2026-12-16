import "server-only";
import { and, count, desc, eq, gte, inArray, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { storeCurrency } from "./config";

/** The owner's time zone, so "today" on the dashboard matches their day. */
export function adminTimeZone() {
  return process.env.ADMIN_TIMEZONE || "America/Vancouver";
}

/** YYYY-MM-DD of a moment in the admin time zone. */
export function dayKey(d: Date, timeZone = adminTimeZone()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}

export type SalesPeriod = { revenueCents: number; orders: number; averageCents: number };
export type DailySales = { day: string; revenueCents: number; orders: number };

const DAY = 24 * 60 * 60 * 1000;

function period(rows: { totalCents: number }[]): SalesPeriod {
  const revenueCents = rows.reduce((s, r) => s + r.totalCents, 0);
  return { revenueCents, orders: rows.length, averageCents: rows.length ? Math.round(revenueCents / rows.length) : 0 };
}

/**
 * Everything the Overview page shows. Sales count paid orders in the store
 * currency (refunded orders are left out); days follow the admin time zone.
 */
export async function dashboardStats(now = new Date(), days = 30) {
  const tz = adminTimeZone();
  const currency = storeCurrency();
  const since = new Date(now.getTime() - (days * 2 + 1) * DAY);

  const paid = await db
    .select({ number: schema.orders.number, totalCents: schema.orders.totalCents, paidAt: schema.orders.paidAt, currency: schema.orders.currency })
    .from(schema.orders)
    .where(and(eq(schema.orders.paymentStatus, "paid"), gte(schema.orders.paidAt, since)));
  const sales = paid.filter((o) => o.paidAt && o.currency.toLowerCase() === currency);

  // Day buckets: today and the days before it, oldest first.
  const series: DailySales[] = [];
  for (let i = days - 1; i >= 0; i--) series.push({ day: dayKey(new Date(now.getTime() - i * DAY), tz), revenueCents: 0, orders: 0 });
  const byDay = new Map(series.map((d) => [d.day, d]));
  const inSeries: typeof sales = [];
  const before: typeof sales = [];
  for (const o of sales) {
    const bucket = byDay.get(dayKey(o.paidAt!, tz));
    if (bucket) {
      bucket.revenueCents += o.totalCents;
      bucket.orders += 1;
      inSeries.push(o);
    } else if (o.paidAt! < now) before.push(o);
  }
  const today = series[series.length - 1].day;
  const weekDays = new Set(series.slice(-7).map((d) => d.day));
  // The comparison window is the same number of days just before the chart.
  const firstDay = series[0].day;
  const previous = before.filter((o) => {
    const k = dayKey(o.paidAt!, tz);
    return k < firstDay && k >= dayKey(new Date(now.getTime() - (days * 2 - 1) * DAY), tz);
  });

  const numbers = inSeries.map((o) => o.number);
  const topProducts = numbers.length
    ? await db
        .select({
          title: schema.orderItems.productTitle,
          image: sql<string | null>`max(${schema.orderItems.imageUrl})`,
          units: sql<number>`sum(${schema.orderItems.quantity})`,
          revenueCents: sql<number>`sum(${schema.orderItems.quantity} * ${schema.orderItems.unitPriceCents})`,
        })
        .from(schema.orderItems)
        .where(inArray(schema.orderItems.orderNumber, numbers))
        .groupBy(schema.orderItems.productTitle)
        .orderBy(desc(sql`sum(${schema.orderItems.quantity})`))
        .limit(5)
    : [];

  const viewsSince = new Date(now.getTime() - days * DAY);
  const mostViewed = await db
    .select({ handle: schema.products.handle, title: schema.products.title, images: schema.products.images, views: count() })
    .from(schema.productViews)
    .innerJoin(schema.products, eq(schema.products.id, schema.productViews.productId))
    .where(gte(schema.productViews.viewedAt, viewsSince))
    .groupBy(schema.products.id)
    .orderBy(desc(count()))
    .limit(5);

  const fulfilmentCount = async (kind: "manual" | "printful", statuses: (typeof schema.FULFILLMENT_STATUSES)[number][]) => {
    const [r] = await db
      .select({ n: count() })
      .from(schema.fulfillments)
      .innerJoin(schema.orders, eq(schema.orders.number, schema.fulfillments.orderNumber))
      .where(and(eq(schema.fulfillments.kind, kind), inArray(schema.fulfillments.status, statuses), eq(schema.orders.paymentStatus, "paid")));
    return r.n;
  };
  const total = async (table: typeof schema.customers | typeof schema.subscribers, after?: Date) => {
    const [r] = await db
      .select({ n: count() })
      .from(table)
      .where(after ? gte(table.createdAt, after) : undefined);
    return r.n;
  };
  const [toShip, printfulProblems, [{ n: pendingReviews }], customers, newCustomers, subscribers, newSubscribers, recentOrders] = await Promise.all([
    fulfilmentCount("manual", ["pending"]),
    fulfilmentCount("printful", ["failed", "on_hold"]),
    db.select({ n: count() }).from(schema.reviews).where(eq(schema.reviews.published, false)),
    total(schema.customers),
    total(schema.customers, viewsSince),
    total(schema.subscribers),
    total(schema.subscribers, viewsSince),
    db
      .select()
      .from(schema.orders)
      .where(inArray(schema.orders.paymentStatus, ["paid", "refunded"]))
      .orderBy(desc(schema.orders.number))
      .limit(6),
  ]);

  return {
    currency,
    timeZone: tz,
    today: period(inSeries.filter((o) => dayKey(o.paidAt!, tz) === today)),
    week: period(inSeries.filter((o) => weekDays.has(dayKey(o.paidAt!, tz)))),
    month: period(inSeries),
    previousMonth: period(previous),
    series,
    topProducts: topProducts.map((p) => ({ ...p, units: Number(p.units), revenueCents: Number(p.revenueCents) })),
    mostViewed: mostViewed.map((p) => ({ handle: p.handle, title: p.title, image: p.images[0] ?? null, views: p.views })),
    attention: { toShip, printfulProblems, pendingReviews },
    audience: { customers, newCustomers, subscribers, newSubscribers },
    recentOrders,
  };
}

/** Percent change from `before` to `now`, or null when there's nothing to compare with. */
export function percentChange(now: number, before: number) {
  if (!before) return null;
  return Math.round(((now - before) / before) * 100);
}
