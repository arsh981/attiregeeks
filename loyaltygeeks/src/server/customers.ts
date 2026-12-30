import "server-only";
import { and, eq, inArray, isNotNull, or, sql } from "drizzle-orm";
import { schema, type Tx, db } from "@/db";
import { moneyOffLabel, normalizeEmail, normalizePhone, type RewardLevel } from "@/lib/loyalty";
import { scheduleWalletSync } from "@/server/wallet";

export type ContactInput = {
  name?: string | null;
  phone?: string | null;
  email?: string | null;
  birthday?: string | null; // YYYY-MM-DD
  marketingOptIn?: boolean;
  homeLocationId?: string | null;
  /** The customer ticked "send me offers" themselves (clears an earlier unsubscribe). */
  selfOptIn?: boolean;
};

/**
 * Find a CRM contact by phone or email inside one organization, or create it.
 * New details fill in blanks; existing details are not overwritten with empty values.
 */
export async function upsertCustomer(tx: Tx | typeof db, orgId: string, input: ContactInput) {
  const phone = normalizePhone(input.phone);
  const email = normalizeEmail(input.email);
  if (!phone && !email) throw new Error("A phone number or email is needed");

  const matchers = [];
  if (phone) matchers.push(eq(schema.customers.phone, phone));
  if (email) matchers.push(eq(schema.customers.email, email));
  const [existing] = await tx
    .select()
    .from(schema.customers)
    .where(and(eq(schema.customers.orgId, orgId), or(...matchers)))
    .limit(1);

  if (existing) {
    const patch: Partial<typeof schema.customers.$inferInsert> = {};
    if (input.name && !existing.name) patch.name = input.name.trim();
    if (phone && !existing.phone) patch.phone = phone;
    if (email && !existing.email) patch.email = email;
    if (input.birthday && !existing.birthday) patch.birthday = input.birthday;
    // Staff can't re-subscribe someone who unsubscribed; only the customer can.
    if (input.marketingOptIn && !existing.marketingOptIn && (!existing.unsubscribedAt || input.selfOptIn)) {
      patch.marketingOptIn = true;
      patch.unsubscribedAt = null;
    }
    if (Object.keys(patch).length) {
      const [updated] = await tx
        .update(schema.customers)
        .set(patch)
        .where(eq(schema.customers.id, existing.id))
        .returning();
      return updated;
    }
    return existing;
  }

  const [created] = await tx
    .insert(schema.customers)
    .values({
      orgId,
      name: input.name?.trim() || null,
      phone,
      email,
      birthday: input.birthday || null,
      marketingOptIn: !!input.marketingOptIn,
      homeLocationId: input.homeLocationId ?? null,
    })
    .returning();
  return created;
}

/** Points in cents at the business's current rate: its lowest money-off level. */
function pointsValueSql(orgId: string, points: number) {
  return sql<number>`(select ${points}::float8 * ${schema.organizations.rewardValueCents} / nullif(${schema.organizations.rewardThreshold}, 0) from ${schema.organizations} where ${schema.organizations.id} = ${orgId})`;
}

/** Change a balance and write the ledger row in the same transaction. */
export async function applyPoints(
  tx: Tx,
  args: {
    orgId: string;
    customerId: string;
    points: number;
    type: "earn" | "redeem" | "bonus" | "adjust";
    locationId?: string | null;
    orderId?: string | null;
    note?: string | null;
    /** Money value, same sign as points. Left out = points at today's rate (see pointsValueSql). */
    valueCents?: number | null;
  },
) {
  if (args.points === 0) return;
  const [row] = await tx
    .update(schema.customers)
    .set({
      pointsBalance: sql`${schema.customers.pointsBalance} + ${args.points}`,
      lifetimePoints:
        args.points > 0
          ? sql`${schema.customers.lifetimePoints} + ${args.points}`
          : schema.customers.lifetimePoints,
      walletUpdatedAt: sql`now()`,
    })
    .where(and(eq(schema.customers.id, args.customerId), eq(schema.customers.orgId, args.orgId)))
    .returning({ balance: schema.customers.pointsBalance });
  if (!row) throw new Error("Customer not found");
  if (row.balance < 0) throw new Error("Not enough points");
  await tx.insert(schema.pointsTransactions).values({
    orgId: args.orgId,
    customerId: args.customerId,
    locationId: args.locationId ?? null,
    orderId: args.orderId ?? null,
    type: args.type,
    points: args.points,
    valueCents: args.valueCents ?? pointsValueSql(args.orgId, args.points),
    note: args.note ?? null,
  });
  scheduleWalletSync(args.customerId);
}

export async function recordVisit(tx: Tx, customerId: string, spentCents: number) {
  await tx
    .update(schema.customers)
    .set({
      visitCount: sql`${schema.customers.visitCount} + 1`,
      totalSpentCents: sql`${schema.customers.totalSpentCents} + ${spentCents}`,
      lastVisitAt: new Date(),
    })
    .where(eq(schema.customers.id, customerId));
}

/**
 * Save a business's money-off levels (already checked and sorted). The lowest one is the
 * standard reward on the business; the rest live in the rewards menu. A changed level gets a
 * new row, so an order page opened earlier can't spend a different number of points than it showed.
 */
export async function saveRewardLevels(org: { id: string; currency: string }, levels: RewardLevel[]) {
  const [first, ...rest] = levels;
  await db.transaction(async (tx) => {
    await tx
      .update(schema.organizations)
      .set({ rewardThreshold: first.points, rewardValueCents: first.valueCents })
      .where(eq(schema.organizations.id, org.id));
    const current = await tx
      .select()
      .from(schema.rewards)
      .where(and(eq(schema.rewards.orgId, org.id), eq(schema.rewards.active, true), isNotNull(schema.rewards.valueCents)));
    const same = (r: (typeof current)[number], l: RewardLevel) => r.pointsCost === l.points && r.valueCents === l.valueCents;
    const gone = current.filter((r) => !rest.some((l) => same(r, l))).map((r) => r.id);
    const added = rest.filter((l) => !current.some((r) => same(r, l)));
    if (gone.length) await tx.update(schema.rewards).set({ active: false }).where(inArray(schema.rewards.id, gone));
    if (added.length) {
      await tx.insert(schema.rewards).values(
        added.map((l) => ({ orgId: org.id, name: moneyOffLabel(l.valueCents, org.currency), pointsCost: l.points, valueCents: l.valueCents })),
      );
    }
  });
}

/** Active rewards menu for a business, cheapest first. */
export async function getRewards(orgId: string) {
  return db
    .select()
    .from(schema.rewards)
    .where(and(eq(schema.rewards.orgId, orgId), eq(schema.rewards.active, true)))
    .orderBy(schema.rewards.pointsCost);
}
