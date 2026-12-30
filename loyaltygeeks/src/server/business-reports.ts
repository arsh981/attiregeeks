import "server-only";
import { and, asc, desc, eq, sql, type SQL } from "drizzle-orm";
import type { PgColumn } from "drizzle-orm/pg-core";
import { db, schema } from "@/db";
import { DEFAULT_PERIOD, PERIODS, type PeriodKey } from "@/lib/business-reports";
import { FUND_TZ } from "./rewards-fund";

/**
 * Reports for platform admins: how every business is doing, and one business over time.
 * Nothing here checks who is asking; pages must call requirePlatformAdmin() first.
 */

const O = schema.orders;
const C = schema.customers;
const P = schema.pointsTransactions;
const R = schema.reviews;

/** Orders that count as sales: not cancelled, and not an online payment that never went through or was given back. */
export const isSale = sql`${O.status} <> 'cancelled' and ${O.paymentStatus} not in ('pending', 'failed', 'refunded')`;

export type Totals = {
  orders: number;
  salesCents: number;
  newCustomers: number;
  pointsGiven: number;
  rewardsUsed: number;
  reviews: number;
  /** Average stars, null without reviews. */
  rating: number | null;
};

const NONE: Totals = { orders: 0, salesCents: 0, newCustomers: 0, pointsGiven: 0, rewardsUsed: 0, reviews: 0, rating: null };

/** The first day of the period (which ends today) in the business time zone, by the database clock. */
async function periodStart(days: number): Promise<string> {
  const [r] = await db.execute<{ d: string }>(sql`select to_char((now() at time zone ${FUND_TZ})::date - ${days - 1}::int, 'YYYY-MM-DD') as d`);
  return r!.d;
}

export function addDays(date: string, by: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + by);
  return d.toISOString().slice(0, 10);
}

/** Midnight at the start of a day in the business time zone. */
const at = (date: string) => sql`(${date}::timestamp at time zone ${FUND_TZ})`;

/** Totals per business from `from` up to (not including) `to`. */
async function totalsByOrg(from: string, to: string, orgId?: string): Promise<Map<string, Totals>> {
  const during = (org: PgColumn, created: PgColumn, extra?: SQL) =>
    and(orgId ? eq(org, orgId) : undefined, sql`${created} >= ${at(from)}`, sql`${created} < ${at(to)}`, extra);
  const [orders, customers, points, reviews] = await Promise.all([
    db
      .select({ orgId: O.orgId, orders: sql<number>`count(*)::int`, salesCents: sql<number>`coalesce(sum(${O.totalCents}), 0)::float8` })
      .from(O)
      .where(during(O.orgId, O.createdAt, isSale))
      .groupBy(O.orgId),
    db.select({ orgId: C.orgId, newCustomers: sql<number>`count(*)::int` }).from(C).where(during(C.orgId, C.createdAt)).groupBy(C.orgId),
    db
      .select({
        orgId: P.orgId,
        pointsGiven: sql<number>`coalesce(sum(${P.points}) filter (where ${P.type} in ('earn', 'bonus')), 0)::float8`,
        rewardsUsed: sql<number>`(count(*) filter (where ${P.type} = 'redeem'))::int`,
      })
      .from(P)
      .where(during(P.orgId, P.createdAt))
      .groupBy(P.orgId),
    db
      .select({ orgId: R.orgId, reviews: sql<number>`count(*)::int`, rating: sql<number>`round(avg(${R.rating}), 1)::float8` })
      .from(R)
      .where(during(R.orgId, R.createdAt))
      .groupBy(R.orgId),
  ]);
  const out = new Map<string, Totals>();
  for (const { orgId: id, ...values } of [...orders, ...customers, ...points, ...reviews]) {
    out.set(id, { ...NONE, ...out.get(id), ...values });
  }
  return out;
}

export type BusinessReport = { now: Totals; before: Totals; totalCustomers: number };

/** Every business: this period and the same length of time before it, by business id. */
export async function allBusinessReports(key: PeriodKey = DEFAULT_PERIOD): Promise<Map<string, BusinessReport>> {
  const { days } = PERIODS[key];
  const start = await periodStart(days);
  const [now, before, customers, orgs] = await Promise.all([
    totalsByOrg(start, addDays(start, days)),
    totalsByOrg(addDays(start, -days), start),
    db.select({ orgId: C.orgId, n: sql<number>`count(*)::int` }).from(C).groupBy(C.orgId),
    db.select({ id: schema.organizations.id }).from(schema.organizations),
  ]);
  const total = new Map(customers.map((c) => [c.orgId, c.n]));
  return new Map(orgs.map(({ id }) => [id, { now: now.get(id) ?? NONE, before: before.get(id) ?? NONE, totalCustomers: total.get(id) ?? 0 }]));
}

/** One bar on the charts: a day, or a week starting on `from`. */
export type Bucket = { from: string; to: string; orders: number; salesCents: number; newCustomers: number; pointsGiven: number; rewardsUsed: number };

export async function businessReport(orgId: string, key: PeriodKey) {
  const { days, bucketDays } = PERIODS[key];
  const start = await periodStart(days);
  const end = addDays(start, days);
  // Which bar a row belongs to, counting from the first day. The numbers are from PERIODS, never user input.
  const slot = (created: PgColumn) =>
    sql<number>`(((${created} at time zone ${sql.raw(`'${FUND_TZ.replace(/'/g, "''")}'`)})::date - ${sql.raw(`'${start}'`)}::date) / ${sql.raw(String(bucketDays))})::int`;
  const during = (org: PgColumn, created: PgColumn) => and(eq(org, orgId), sql`${created} >= ${at(start)}`, sql`${created} < ${at(end)}`);
  const L = schema.locations;

  const [now, before, orders, customers, points, locations, balance, reviews] = await Promise.all([
    totalsByOrg(start, end, orgId),
    totalsByOrg(addDays(start, -days), start, orgId),
    db
      .select({ i: slot(O.createdAt), orders: sql<number>`count(*)::int`, salesCents: sql<number>`coalesce(sum(${O.totalCents}), 0)::float8` })
      .from(O)
      .where(and(during(O.orgId, O.createdAt), isSale))
      .groupBy(slot(O.createdAt)),
    db.select({ i: slot(C.createdAt), newCustomers: sql<number>`count(*)::int` }).from(C).where(during(C.orgId, C.createdAt)).groupBy(slot(C.createdAt)),
    db
      .select({
        i: slot(P.createdAt),
        pointsGiven: sql<number>`coalesce(sum(${P.points}) filter (where ${P.type} in ('earn', 'bonus')), 0)::float8`,
        rewardsUsed: sql<number>`(count(*) filter (where ${P.type} = 'redeem'))::int`,
      })
      .from(P)
      .where(during(P.orgId, P.createdAt))
      .groupBy(slot(P.createdAt)),
    db
      .select({
        id: L.id,
        name: L.name,
        isFranchise: L.isFranchise,
        orders: sql<number>`count(${O.id})::int`,
        online: sql<number>`(count(${O.id}) filter (where ${O.channel} = 'online'))::int`,
        salesCents: sql<number>`coalesce(sum(${O.totalCents}), 0)::float8`,
      })
      .from(L)
      .leftJoin(O, and(eq(O.locationId, L.id), isSale, sql`${O.createdAt} >= ${at(start)}`, sql`${O.createdAt} < ${at(end)}`))
      .where(eq(L.orgId, orgId))
      .groupBy(L.id)
      .orderBy(desc(sql`coalesce(sum(${O.totalCents}), 0)`), asc(L.createdAt)),
    db
      .select({ customers: sql<number>`count(*)::int`, points: sql<number>`coalesce(sum(${C.pointsBalance}), 0)::float8` })
      .from(C)
      .where(eq(C.orgId, orgId)),
    db
      .select({
        id: R.id,
        rating: R.rating,
        author: R.authorName,
        body: R.body,
        replied: sql<boolean>`${R.status} = 'replied'`,
        on: sql<string>`to_char(${R.createdAt} at time zone ${FUND_TZ}, 'Mon DD, YYYY')`,
      })
      .from(R)
      .where(eq(R.orgId, orgId))
      .orderBy(desc(R.createdAt))
      .limit(5),
  ]);

  const buckets: Bucket[] = Array.from({ length: days / bucketDays }, (_, i) => ({
    from: addDays(start, i * bucketDays),
    to: addDays(start, (i + 1) * bucketDays - 1),
    orders: 0,
    salesCents: 0,
    newCustomers: 0,
    pointsGiven: 0,
    rewardsUsed: 0,
  }));
  for (const { i, ...values } of [...orders, ...customers, ...points]) Object.assign(buckets[i]!, values);

  return {
    now: now.get(orgId) ?? NONE,
    before: before.get(orgId) ?? NONE,
    totalCustomers: balance[0]!.customers,
    pointsOutstanding: balance[0]!.points,
    buckets,
    locations,
    reviews,
  };
}
