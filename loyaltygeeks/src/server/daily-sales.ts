import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { addDays, isSale } from "./business-reports";
import { FUND_TZ } from "./rewards-fund";

/** Daily sales report: what each store sold on a day or over a range of days, by the clock at that store. */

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

/** Days shown under a single day. */
const DAYS_AROUND = 30;
/** Longest range, and the longest drawn day by day. Longer ones are grouped into weeks. */
export const MAX_DAYS = 366;
const MAX_DAILY = 62;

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

/** Days from `from` to `to`, both included. */
export const daysIn = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1;

/** The first day of the month up to `day`: Dec 29 gives Nov 30, Mar 31 gives Mar 1. */
export function monthBack(day: string): string {
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  const lastOfPrevious = new Date(Date.UTC(y, m - 1, 0)).getUTCDate();
  return addDays(new Date(Date.UTC(y, m - 2, Math.min(d, lastOfPrevious))).toISOString().slice(0, 10), 1);
}

/** Turns what was asked into a range that can be shown: in order, not in the future, not too long. Nothing asked = today. */
export function cleanRange(from: string | null, to: string | null, today: string): { from: string; to: string; shortened: boolean } {
  let a = from ?? to ?? today;
  let b = to ?? from ?? today;
  if (a > b) [a, b] = [b, a];
  if (b > today) b = today;
  if (a > b) a = b;
  const shortened = daysIn(a, b) > MAX_DAYS;
  return { from: shortened ? addDays(b, 1 - MAX_DAYS) : a, to: b, shortened };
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

export type SalesReport = {
  from: string;
  to: string;
  today: string;
  /** The range asked for was longer than MAX_DAYS, so it starts later. */
  shortened: boolean;
  total: SalesSum;
  /** The same weekday a week earlier for one day, or the same number of days just before for a range. */
  before: SalesSum & { from: string; to: string };
  bySource: Record<SaleSource, SalesSum>;
  /** Every store asked for, also those without sales. */
  stores: (SalesSum & { id: string; name: string; isFranchise: boolean })[];
  /**
   * Oldest first, with a row for days without sales. For one day it's the 30 days up to it,
   * for a range the days in it, and for a long range its weeks (the last can be shorter).
   */
  rows: (SalesSum & { from: string; to: string })[];
  weekly: boolean;
};

/** Sales for one day or a range of days. `stores` must already be limited to what the reader may see. */
export async function salesReport(
  orgId: string,
  stores: { id: string; name: string; isFranchise: boolean }[],
  asked: { from: string | null; to: string | null },
  locationId?: string | null,
): Promise<SalesReport> {
  const today = await currentDay(orgId, locationId);
  const { from, to, shortened } = cleanRange(asked.from, asked.to, today);
  const days = daysIn(from, to);
  const back = days === 1 ? 7 : days;
  const before = { from: addDays(from, -back), to: addDays(to, -back) };
  const listFrom = days === 1 ? addDays(to, 1 - DAYS_AROUND) : from;
  const ids = new Set(stores.map((s) => s.id));
  const all = (await salesByDay(orgId, before.from < listFrom ? before.from : listFrom, to, locationId)).filter((r) => ids.has(r.locationId));
  const between = (a: string, b: string) => all.filter((r) => r.day >= a && r.day <= b);
  const those = between(from, to);
  const source = (s: SaleSource) => sumSales(those.filter((r) => r.source === s));
  const weekly = days > MAX_DAILY;
  const step = weekly ? 7 : 1;
  const rows = Array.from({ length: Math.ceil(daysIn(listFrom, to) / step) }, (_, i) => {
    const start = addDays(listFrom, i * step);
    const last = addDays(start, step - 1);
    const end = last > to ? to : last;
    return { from: start, to: end, ...sumSales(between(start, end)) };
  });
  return {
    from,
    to,
    today,
    shortened,
    total: sumSales(those),
    before: { ...before, ...sumSales(between(before.from, before.to)) },
    bySource: { online: source("online"), in_store: source("in_store"), clover: source("clover") },
    stores: stores
      .filter((s) => !locationId || s.id === locationId)
      .map(({ id, name, isFranchise }) => ({ id, name, isFranchise, ...sumSales(those.filter((r) => r.locationId === id)) })),
    rows,
    weekly,
  };
}
