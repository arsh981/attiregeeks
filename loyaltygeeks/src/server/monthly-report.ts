import "server-only";
import { and, asc, eq, inArray, notExists, like, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { formatMoney } from "@/lib/loyalty";
import { isSale } from "./business-reports";
import { IMPORT_NOTE } from "./customer-import";
import { getFeatures, saveFeatureConfig } from "./features";
import { appUrl, sendAccountEmail } from "./messaging";
import { orgHasAccess } from "./platform";
import { FUND_TZ, fundReport, shiftMonth, type FundRow } from "./rewards-fund";

/** Month-end report: what each store brought in, and what it owes or gets from the rewards fund. */

export type StoreMonth = FundRow & { newMembers: number; sales: number; salesCents: number };

export const monthName = (m: string) =>
  new Date(`${m}-01T00:00:00Z`).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });

export function netText(net: number, money: (c: number) => string) {
  if (net > 0) return `Pays ${money(net)}`;
  if (net < 0) return `Gets ${money(-net)}`;
  return "Nothing owed";
}

/**
 * Every store (or just one) for one month. The last row, with no store, is the brand: members
 * and points that belong to no store. It's left out when empty or when limited to a store.
 */
export async function monthlyReport(orgId: string, month: string, locationId?: string | null): Promise<StoreMonth[]> {
  const C = schema.customers;
  const O = schema.orders;
  const P = schema.pointsTransactions;
  const from = sql`(${`${month}-01`}::timestamp at time zone ${FUND_TZ})`;
  const to = sql`(${`${shiftMonth(month, 1)}-01`}::timestamp at time zone ${FUND_TZ})`;
  const [fund, members, sales] = await Promise.all([
    fundReport(orgId, month, locationId),
    db
      .select({ locationId: C.homeLocationId, n: sql<number>`count(*)::int` })
      .from(C)
      .where(
        and(
          eq(C.orgId, orgId),
          locationId ? eq(C.homeLocationId, locationId) : undefined,
          sql`${C.createdAt} >= ${from}`,
          sql`${C.createdAt} < ${to}`,
          // People moved over from another program didn't join this month.
          notExists(
            db
              .select({ one: sql`1` })
              .from(P)
              .where(and(eq(P.customerId, C.id), like(P.note, `${IMPORT_NOTE}%`))),
          ),
        ),
      )
      .groupBy(C.homeLocationId),
    db
      .select({ locationId: O.locationId, n: sql<number>`count(*)::int`, cents: sql<number>`coalesce(sum(${O.totalCents}), 0)::float8` })
      .from(O)
      .where(and(eq(O.orgId, orgId), locationId ? eq(O.locationId, locationId) : undefined, isSale, sql`${O.createdAt} >= ${from}`, sql`${O.createdAt} < ${to}`))
      .groupBy(O.locationId),
  ]);
  if (!locationId && !fund.some((r) => !r.locationId) && members.some((m) => !m.locationId)) {
    fund.push({ locationId: null, name: null, isFranchise: false, pointsGiven: 0, givenCents: 0, pointsUsed: 0, usedCents: 0, adjustCents: 0, netCents: 0, estimated: 0 });
  }
  return fund.map((r) => {
    const s = sales.find((x) => x.locationId === r.locationId);
    return { ...r, newMembers: members.find((x) => x.locationId === r.locationId)?.n ?? 0, sales: s?.n ?? 0, salesCents: s?.cents ?? 0 };
  });
}

function reportEmail(org: { name: string; currency: string }, month: string, rows: StoreMonth[]) {
  const money = (c: number) => formatMoney(c, org.currency);
  const n = (x: number) => x.toLocaleString("en-US");
  const blocks = rows.map((r) =>
    [
      r.locationId ? r.name : "Brand (not tied to a store)",
      `  New members: ${n(r.newMembers)}`,
      ...(r.locationId ? [`  Sales: ${money(r.salesCents)} (${n(r.sales)})`] : []),
      `  Points given: ${n(r.pointsGiven)} (${money(r.givenCents)})`,
      `  Points used on rewards: ${n(r.pointsUsed)} (${money(r.usedCents)})`,
      ...(r.adjustCents ? [`  Refunds and changes: ${money(r.adjustCents)}`] : []),
      `  Rewards fund: ${netText(r.netCents, money)}`,
    ].join("\n"),
  );
  return [
    `Here is the ${monthName(month)} report for ${org.name}.`,
    ...blocks,
    "LoyaltyGeeks doesn't move this money. Owners pay each other directly.",
    `See the full report: ${appUrl(`/dashboard/rewards-fund?month=${month}`)}`,
  ].join("\n\n");
}

/** The report is sent on the 1st. Later days only catch up on emails that failed or a missed run. */
const SEND_UNTIL_DAY = 5;

/**
 * Emails last month's report for one business: owners and managers get every store, people who
 * work at one store get only theirs. Each person gets a month once. Returns how many were sent.
 */
export async function sendMonthlyReport(org: { id: string; name: string; currency: string }, month: string): Promise<number> {
  const { config } = (await getFeatures(org.id)).monthly_report;
  const sentTo = config.month === month ? [...config.sentTo] : [];
  const M = schema.memberships;
  const people = await db
    .select({ id: schema.users.id, email: schema.users.email, locationId: M.locationId })
    .from(M)
    .innerJoin(schema.users, eq(schema.users.id, M.userId))
    .where(and(eq(M.orgId, org.id), inArray(M.role, ["owner", "manager"])))
    .orderBy(asc(M.createdAt));
  let sent = 0;
  for (const p of people) {
    if (sentTo.includes(p.id)) continue;
    const rows = await monthlyReport(org.id, month, p.locationId);
    if (!rows.length) continue;
    if (!(await sendAccountEmail(p.email, `${org.name}: ${monthName(month)} report`, reportEmail(org, month, rows)))) continue;
    sentTo.push(p.id);
    sent++;
    // Saved after every email, so a crash part way doesn't send anyone a second copy.
    await saveFeatureConfig(org.id, "monthly_report", { month, sentTo });
  }
  return sent;
}

/** Called by the daily scheduler. Only businesses that switched the email on. */
export async function sendDueMonthlyReports(now = new Date()): Promise<number> {
  const [year, m, day] = new Intl.DateTimeFormat("en-CA", { timeZone: FUND_TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(now).split("-");
  if (Number(day) > SEND_UNTIL_DAY) return 0;
  const month = shiftMonth(`${year}-${m}`, -1);
  const F = schema.loyaltyFeatures;
  const orgs = await db
    .select({ id: schema.organizations.id, name: schema.organizations.name, currency: schema.organizations.currency })
    .from(F)
    .innerJoin(schema.organizations, eq(schema.organizations.id, F.orgId))
    .where(and(eq(F.key, "monthly_report"), eq(F.enabled, true), sql`${schema.organizations.deletedAt} is null`));
  let sent = 0;
  for (const org of orgs) {
    try {
      if (await orgHasAccess(org.id)) sent += await sendMonthlyReport(org, month);
    } catch (e) {
      console.error(`[monthly report] failed for ${org.id}`, e);
    }
  }
  return sent;
}
