import "server-only";
import { and, asc, eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";

/**
 * Shared rewards fund: when a brand's stores have different owners, each store pays in for
 * the points it gives and gets back the cost of the rewards it redeems. This only reports
 * the amounts; owners pay each other outside the app.
 */

export const FUND_TZ = process.env.BUSINESS_TIME_ZONE || "America/Vancouver";

export type FundRow = {
  /** null = points no store gave: welcome bonuses, imports, brand-wide adjustments. */
  locationId: string | null;
  name: string | null;
  isFranchise: boolean;
  pointsGiven: number;
  givenCents: number;
  pointsUsed: number;
  usedCents: number;
  /** Refunds, cancellations and manual changes. Positive = the store owes more. */
  adjustCents: number;
  /** Positive = the store pays the fund, negative = the fund pays the store. Always the sum of the columns shown. */
  netCents: number;
  /** Rows from before values were recorded, worked out at today's rate. */
  estimated: number;
};

/** "2026-12", or null if it isn't a month. */
export function parseMonth(v: unknown): string | null {
  return typeof v === "string" && /^20\d\d-(0[1-9]|1[0-2])$/.test(v) ? v : null;
}

export function shiftMonth(month: string, by: number): string {
  const [y, m] = month.split("-").map(Number) as [number, number];
  return new Date(Date.UTC(y, m - 1 + by, 1)).toISOString().slice(0, 7);
}

/** This month in the business time zone, by the database clock. */
export async function currentMonth(): Promise<string> {
  const [r] = await db.execute<{ m: string }>(sql`select to_char(now() at time zone ${FUND_TZ}, 'YYYY-MM') as m`);
  return r!.m;
}

/** One month of the fund: every store (or just one), plus the brand's own row unless limited to a store. */
export async function fundReport(orgId: string, month: string, locationId?: string | null): Promise<FundRow[]> {
  const P = schema.pointsTransactions;
  const O = schema.organizations;
  const start = sql`(${`${month}-01`}::timestamp at time zone ${FUND_TZ})`;
  const end = sql`(${`${shiftMonth(month, 1)}-01`}::timestamp at time zone ${FUND_TZ})`;
  // Older rows have no recorded value: use the order's real discount if there was one, else today's rate.
  const value = sql`coalesce(${P.valueCents},
    case when ${P.type} = 'redeem' and ${schema.orders.discountCents} > 0 then -${schema.orders.discountCents}::float8
      else ${P.points}::float8 * ${O.rewardValueCents} / nullif(${O.rewardThreshold}, 0) end, 0)`;
  const isGiven = sql`${P.type} in ('earn', 'bonus')`;
  const isUsed = sql`${P.type} = 'redeem'`;
  const sums = await db
    .select({
      locationId: P.locationId,
      pointsGiven: sql<number>`coalesce(sum(${P.points}) filter (where ${isGiven}), 0)::float8`,
      givenCents: sql<number>`coalesce(sum(${value}) filter (where ${isGiven}), 0)::float8`,
      pointsUsed: sql<number>`coalesce(-sum(${P.points}) filter (where ${isUsed}), 0)::float8`,
      usedCents: sql<number>`coalesce(-sum(${value}) filter (where ${isUsed}), 0)::float8`,
      adjustCents: sql<number>`coalesce(sum(${value}) filter (where ${P.type} = 'adjust'), 0)::float8`,
      estimated: sql<number>`(count(*) filter (where ${P.valueCents} is null))::int`,
    })
    .from(P)
    .innerJoin(O, eq(O.id, P.orgId))
    .leftJoin(schema.orders, eq(schema.orders.id, P.orderId))
    .where(
      and(
        eq(P.orgId, orgId),
        locationId ? eq(P.locationId, locationId) : undefined,
        sql`${P.createdAt} >= ${start}`,
        sql`${P.createdAt} < ${end}`,
      ),
    )
    .groupBy(P.locationId);
  const locations = await db
    .select({ id: schema.locations.id, name: schema.locations.name, isFranchise: schema.locations.isFranchise })
    .from(schema.locations)
    .where(and(eq(schema.locations.orgId, orgId), locationId ? eq(schema.locations.id, locationId) : undefined))
    .orderBy(asc(schema.locations.createdAt));

  const row = (id: string | null, name: string | null, isFranchise: boolean): FundRow => {
    const s = sums.find((r) => r.locationId === id);
    // Round each column to whole cents, then add up, so the table always adds up as shown.
    const givenCents = Math.round(s?.givenCents ?? 0);
    const usedCents = Math.round(s?.usedCents ?? 0);
    const adjustCents = Math.round(s?.adjustCents ?? 0);
    return {
      locationId: id,
      name,
      isFranchise,
      pointsGiven: s?.pointsGiven ?? 0,
      givenCents,
      pointsUsed: s?.pointsUsed ?? 0,
      usedCents,
      adjustCents,
      netCents: givenCents - usedCents + adjustCents,
      estimated: s?.estimated ?? 0,
    };
  };
  const rows = locations.map((l) => row(l.id, l.name, l.isFranchise));
  if (!locationId && sums.some((r) => r.locationId === null)) rows.push(row(null, null, false));
  return rows;
}
