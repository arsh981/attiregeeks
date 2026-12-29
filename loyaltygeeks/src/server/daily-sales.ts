import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { addDays, isSale } from "./business-reports";
import { FUND_TZ } from "./rewards-fund";

/** Daily sales report: what each store sold on each day, by the clock at that store. */

/** Where a sale came from. "clover" = rung up on Clover with no loyalty customer attached, so it has no order here. */
export type SaleSource = "online" | "in_store" | "clover";

export type SalesSum = {
  sales: number;
  /** What customers paid, the same "sales" as everywhere else in the dashboard. */
  salesCents: number;
  taxCents: number;
  tipCents: number;
  deliveryCents: number;
  discountCents: number;
};
type SalesRow = SalesSum & { day: string; locationId: string; source: SaleSource };

export const REPORT_DAYS = 30;

const NONE: SalesSum = { sales: 0, salesCents: 0, taxCents: 0, tipCents: 0, deliveryCents: 0, discountCents: 0 };

export function sumSales(rows: SalesSum[]): SalesSum {
  const out = { ...NONE };
  for (const r of rows) for (const k of Object.keys(NONE) as (keyof SalesSum)[]) out[k] += r[k];
  return out;
}

/** "2026-12-29", or null if it isn't a real date. */
export function parseDay(v: unknown): string | null {
  if (typeof v !== "string" || !/^20\d\d-\d\d-\d\d$/.test(v)) return null;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v ? v : null;
}

/** Today by the database clock. With stores in several time zones, the one furthest ahead decides. */
export async function currentDay(orgId: string, locationId?: string | null): Promise<string> {
  const L = schema.locations;
  const [r] = await db
    .select({ d: sql<string>`to_char(coalesce(max((now() at time zone ${L.timeZone})::date), (now() at time zone ${FUND_TZ})::date), 'YYYY-MM-DD')` })
    .from(L)
    .where(and(eq(L.orgId, orgId), locationId ? eq(L.id, locationId) : undefined));
  return r!.d;
}

/** Sales per day, store and source for the days `from` to `to`, both included. Days without sales have no row. */
export async function salesByDay(orgId: string, from: string, to: string, locationId?: string | null): Promise<SalesRow[]> {
  const O = schema.orders;
  const V = schema.cloverOrders;
  const L = schema.locations;
  const sum = (c: unknown) => sql<number>`coalesce(sum(${c}), 0)::float8`;
  const day = (created: unknown) => sql<string>`to_char(${created} at time zone ${L.timeZone}, 'YYYY-MM-DD')`;
  const during = (created: unknown) => sql`${created} >= (${from}::timestamp at time zone ${L.timeZone}) and ${created} < (${addDays(to, 1)}::timestamp at time zone ${L.timeZone})`;
  const [orders, clover] = await Promise.all([
    db
      .select({
        day: day(O.createdAt),
        locationId: O.locationId,
        source: O.channel,
        sales: sql<number>`count(*)::int`,
        salesCents: sum(O.totalCents),
        taxCents: sum(O.taxCents),
        tipCents: sum(O.tipCents),
        deliveryCents: sum(O.deliveryFeeCents),
        discountCents: sum(O.discountCents),
      })
      .from(O)
      .innerJoin(L, eq(L.id, O.locationId))
      // A Clover sale that was fully refunded stays as an order worth nothing.
      .where(and(eq(O.orgId, orgId), locationId ? eq(O.locationId, locationId) : undefined, isSale, sql`${O.subtotalCents} > 0`, during(O.createdAt)))
      .groupBy(sql`1`, O.locationId, O.channel),
    // Clover sales with a customer are orders already, so only the ones without an order are added.
    db
      .select({ day: day(V.createdAt), locationId: V.locationId, sales: sql<number>`count(*)::int`, salesCents: sum(V.earnableCents) })
      .from(V)
      .innerJoin(L, eq(L.id, V.locationId))
      .where(and(eq(V.orgId, orgId), locationId ? eq(V.locationId, locationId) : undefined, sql`${V.orderId} is null`, sql`${V.earnableCents} > 0`, during(V.createdAt)))
      .groupBy(sql`1`, V.locationId),
  ]);
  return [...orders, ...clover.map((r) => ({ ...NONE, ...r, source: "clover" as const }))];
}

export type DailySales = {
  day: string;
  today: string;
  total: SalesSum;
  /** The same weekday one week earlier. */
  weekBefore: SalesSum;
  bySource: Record<SaleSource, SalesSum>;
  /** Every store asked for, also those without sales. */
  stores: (SalesSum & { id: string; name: string; isFranchise: boolean })[];
  /** The 30 days ending on `day`, oldest first, with a row for days without sales. */
  days: (SalesSum & { day: string })[];
};

/** One day's report, plus the 30 days up to it. `stores` must already be limited to what the reader may see. */
export async function dailySales(
  orgId: string,
  stores: { id: string; name: string; isFranchise: boolean }[],
  asked: string | null,
  locationId?: string | null,
): Promise<DailySales> {
  const today = await currentDay(orgId, locationId);
  const day = asked && asked <= today ? asked : today;
  const from = addDays(day, 1 - REPORT_DAYS);
  const ids = new Set(stores.map((s) => s.id));
  const rows = (await salesByDay(orgId, from, day, locationId)).filter((r) => ids.has(r.locationId));
  const on = (d: string) => rows.filter((r) => r.day === d);
  const that = on(day);
  const source = (s: SaleSource) => sumSales(that.filter((r) => r.source === s));
  return {
    day,
    today,
    total: sumSales(that),
    weekBefore: sumSales(on(addDays(day, -7))),
    bySource: { online: source("online"), in_store: source("in_store"), clover: source("clover") },
    stores: stores
      .filter((s) => !locationId || s.id === locationId)
      .map(({ id, name, isFranchise }) => ({ id, name, isFranchise, ...sumSales(that.filter((r) => r.locationId === id)) })),
    days: Array.from({ length: REPORT_DAYS }, (_, i) => addDays(from, i)).map((d) => ({ day: d, ...sumSales(on(d)) })),
  };
}
