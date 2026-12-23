import "server-only";
import { and, eq, gte, lte, sql, arrayContains, isNotNull, or, ilike, desc, type SQL } from "drizzle-orm";
import { db, schema } from "@/db";
import type { SegmentRules } from "@/db/schema";
import { formatMoney } from "@/lib/loyalty";

const c = schema.customers;

/** Turn segment rules into a SQL filter over customers. Rules are ANDed together. */
// Dates are computed in SQL (now()) so pages stay request-time only.
export function segmentWhere(orgId: string, rules: SegmentRules): SQL {
  const parts: (SQL | undefined)[] = [eq(c.orgId, orgId)];
  if (rules.minVisits != null) parts.push(gte(c.visitCount, rules.minVisits));
  if (rules.maxVisits != null) parts.push(lte(c.visitCount, rules.maxVisits));
  if (rules.minSpentCents != null) parts.push(gte(c.totalSpentCents, rules.minSpentCents));
  if (rules.minPoints != null) parts.push(gte(c.pointsBalance, rules.minPoints));
  if (rules.inactiveDays != null) {
    parts.push(and(isNotNull(c.lastVisitAt), sql`${c.lastVisitAt} < now() - make_interval(days => ${rules.inactiveDays})`));
  }
  if (rules.activeWithinDays != null) {
    parts.push(sql`${c.lastVisitAt} >= now() - make_interval(days => ${rules.activeWithinDays})`);
  }
  if (rules.birthdayMonth != null) {
    parts.push(sql`extract(month from ${c.birthday}) = ${rules.birthdayMonth}`);
  }
  if (rules.tag) parts.push(arrayContains(c.tags, [rules.tag]));
  if (rules.locationId) parts.push(eq(c.homeLocationId, rules.locationId));
  if (rules.marketingOptInOnly) parts.push(eq(c.marketingOptIn, true));
  return and(...parts)!;
}

function listWhere(orgId: string, rules: SegmentRules = {}, q?: string) {
  const filters = [segmentWhere(orgId, rules)];
  if (q) {
    const like = `%${q.trim()}%`;
    filters.push(or(ilike(c.name, like), ilike(c.email, like), ilike(c.phone, like))!);
  }
  return and(...filters);
}

export async function listCustomers(
  orgId: string,
  opts: { rules?: SegmentRules; q?: string; limit?: number; offset?: number } = {},
) {
  return db
    .select()
    .from(c)
    .where(listWhere(orgId, opts.rules, opts.q))
    .orderBy(desc(c.lastVisitAt), desc(c.createdAt))
    .limit(opts.limit ?? 100)
    .offset(opts.offset ?? 0);
}

/** Every matching customer, for the spreadsheet download. */
export async function exportCustomers(orgId: string, opts: { rules?: SegmentRules; q?: string } = {}) {
  return db
    .select({
      name: c.name,
      phone: c.phone,
      email: c.email,
      birthday: c.birthday,
      pointsBalance: c.pointsBalance,
      lifetimePoints: c.lifetimePoints,
      visitCount: c.visitCount,
      totalSpentCents: c.totalSpentCents,
      creditCents: c.creditCents,
      lastVisitAt: c.lastVisitAt,
      marketingOptIn: c.marketingOptIn,
      unsubscribedAt: c.unsubscribedAt,
      tags: c.tags,
      homeStore: schema.locations.name,
      createdAt: c.createdAt,
    })
    .from(c)
    .leftJoin(schema.locations, eq(schema.locations.id, c.homeLocationId))
    .where(listWhere(orgId, opts.rules, opts.q))
    .orderBy(sql`${c.lastVisitAt} desc nulls last`, desc(c.createdAt));
}

export async function countSegment(orgId: string, rules: SegmentRules) {
  const [row] = await db.select({ n: sql<number>`count(*)::int` }).from(c).where(segmentWhere(orgId, rules));
  return row.n;
}

/** Human-readable summary of a segment's rules. */
export function describeRules(rules: SegmentRules, locationNames: Record<string, string> = {}, currency = "usd"): string {
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const out: string[] = [];
  if (rules.minVisits != null) out.push(`${rules.minVisits}+ visits`);
  if (rules.maxVisits != null) out.push(`at most ${rules.maxVisits} visits`);
  if (rules.minSpentCents != null) out.push(`spent ${formatMoney(rules.minSpentCents, currency).replace(/\.00$/, "")}+`);
  if (rules.minPoints != null) out.push(`${rules.minPoints}+ points`);
  if (rules.inactiveDays != null) out.push(`no visit in ${rules.inactiveDays}+ days`);
  if (rules.activeWithinDays != null) out.push(`visited in last ${rules.activeWithinDays} days`);
  if (rules.birthdayMonth != null) out.push(`birthday in ${months[rules.birthdayMonth - 1]}`);
  if (rules.tag) out.push(`tagged "${rules.tag}"`);
  if (rules.locationId) out.push(`home store ${locationNames[rules.locationId] ?? "(removed)"}`);
  if (rules.marketingOptInOnly) out.push("opted in to marketing");
  return out.length ? out.join(" · ") : "Everyone";
}
