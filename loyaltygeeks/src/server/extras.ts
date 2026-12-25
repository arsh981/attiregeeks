import "server-only";
import { and, eq, gt, isNotNull, isNull, sql } from "drizzle-orm";
import { db, schema, type Tx } from "@/db";
import { applyPoints } from "./customers";
import { challengeProgress, getFeatures, realPurchase, stampCard } from "./features";
import { findCustomerByMember, scheduleWalletSync } from "./wallet";

/** What the optional features do when a customer buys something, plus using stamps, offers and VIP. */

/**
 * Call once a purchase is real (rung up, paid online, or handed over). Pays out a waiting
 * friend referral and any challenge this purchase finished. Safe to call twice for one order.
 */
export async function afterPurchase(tx: Tx, orderId: string) {
  const [order] = await tx.select().from(schema.orders).where(and(eq(schema.orders.id, orderId), realPurchase));
  if (!order?.customerId) return;
  const f = await getFeatures(order.orgId, tx);
  if (f.referrals.enabled) await payReferral(tx, order, f.referrals.config);
  if (f.challenges.enabled) await payChallenges(tx, order);
  // The stamp count is on the wallet card, and a purchase can add a stamp without adding points.
  if (f.stamps.enabled) await touchCard(tx, order.customerId);
}

type Order = typeof schema.orders.$inferSelect;

async function touchCard(tx: Tx, customerId: string) {
  await tx.update(schema.customers).set({ walletUpdatedAt: sql`now()` }).where(eq(schema.customers.id, customerId));
  scheduleWalletSync(customerId);
}

async function payReferral(tx: Tx, order: Order, config: { referrerPoints: number; friendPoints: number; minSpendCents: number; maxPerMonth: number }) {
  if (order.subtotalCents - order.discountCents < config.minSpendCents) return;
  const R = schema.referrals;
  const [ref] = await tx
    .select()
    .from(R)
    .where(and(eq(R.friendId, order.customerId!), isNull(R.rewardedAt)))
    .for("update");
  if (!ref) return;
  // Lock the referrer so two friends paying at once can't both slip under the monthly limit.
  await tx.select({ id: schema.customers.id }).from(schema.customers).where(eq(schema.customers.id, ref.referrerId)).for("update");
  const [month] = await tx
    .select({ n: sql<number>`count(*)::int` })
    .from(R)
    .where(and(eq(R.referrerId, ref.referrerId), isNotNull(R.rewardedAt), gt(R.rewardedAt, sql`now() - interval '30 days'`), gt(R.referrerPoints, 0)));
  // Over the limit the friend still gets their welcome; the referrer doesn't earn more this month.
  const referrerPoints = month!.n < config.maxPerMonth ? config.referrerPoints : 0;
  await tx
    .update(R)
    .set({ rewardedAt: sql`now()`, orderId: order.id, referrerPoints, friendPoints: config.friendPoints })
    .where(eq(R.id, ref.id));
  const give = { orgId: order.orgId, type: "bonus" as const, locationId: order.locationId };
  await applyPoints(tx, { ...give, customerId: ref.referrerId, points: referrerPoints, note: "Referred a friend" });
  await applyPoints(tx, { ...give, customerId: ref.friendId, points: config.friendPoints, note: "Joined through a friend" });
}

async function payChallenges(tx: Tx, order: Order) {
  // One purchase at a time per customer, so progress is counted once.
  await tx.select({ id: schema.customers.id }).from(schema.customers).where(eq(schema.customers.id, order.customerId!)).for("update");
  for (const p of await challengeProgress(order.orgId, order.customerId!, tx)) {
    if (p.done || p.have < p.challenge.target) continue;
    const [won] = await tx
      .insert(schema.challengeCompletions)
      .values({ challengeId: p.challenge.id, customerId: order.customerId!, period: p.period, points: p.challenge.bonusPoints, orderId: order.id })
      .onConflictDoNothing()
      .returning();
    if (won) {
      await applyPoints(tx, {
        orgId: order.orgId,
        customerId: order.customerId!,
        points: p.challenge.bonusPoints,
        type: "bonus",
        locationId: order.locationId,
        note: `Challenge done: ${p.challenge.name}`,
      });
    }
  }
}

/** A purchase was cancelled or fully refunded: take back the bonuses it unlocked. */
export async function undoPurchaseBonuses(tx: Tx, orderId: string) {
  const [order] = await tx.select().from(schema.orders).where(eq(schema.orders.id, orderId));
  if (!order) return;
  const [ref] = await tx.select().from(schema.referrals).where(eq(schema.referrals.orderId, orderId)).for("update");
  if (ref) {
    // Back to waiting: the friend's next purchase can pay it out.
    await tx.update(schema.referrals).set({ rewardedAt: null, orderId: null, referrerPoints: 0, friendPoints: 0 }).where(eq(schema.referrals.id, ref.id));
    await takeBonus(tx, order, ref.referrerId, ref.referrerPoints);
    await takeBonus(tx, order, ref.friendId, ref.friendPoints);
  }
  const won = await tx.delete(schema.challengeCompletions).where(eq(schema.challengeCompletions.orderId, orderId)).returning();
  for (const w of won) await takeBonus(tx, order, w.customerId, w.points);
}

/** Never below zero: the points may already be spent. */
async function takeBonus(tx: Tx, order: Order, customerId: string, points: number) {
  const [c] = await tx.select({ balance: schema.customers.pointsBalance }).from(schema.customers).where(eq(schema.customers.id, customerId)).for("update");
  const n = Math.min(points, Math.max(0, c?.balance ?? 0));
  if (n <= 0) return;
  await applyPoints(tx, { orgId: order.orgId, customerId, points: -n, type: "adjust", locationId: order.locationId, note: `Bonus taken back: order #${order.number} cancelled` });
}

// ---------- Joining through a friend ----------

/** Whose link this is, when referrals are on. Null for anything else. */
export async function findReferrer(orgId: string, member: string | null | undefined) {
  if (!member || !(await getFeatures(orgId)).referrals.enabled) return null;
  return findCustomerByMember(orgId, member);
}

/** Remember who brought in a brand-new member. */
export async function recordReferral(orgId: string, referrerId: string, friendId: string) {
  if (referrerId === friendId) return;
  await db.insert(schema.referrals).values({ orgId, referrerId, friendId }).onConflictDoNothing();
}

// ---------- At the counter (called inside a staff action) ----------

async function lockCustomer(tx: Tx, orgId: string, customerId: string) {
  const [c] = await tx
    .select()
    .from(schema.customers)
    .where(and(eq(schema.customers.id, customerId), eq(schema.customers.orgId, orgId)))
    .for("update");
  if (!c) throw new Error("Customer not found");
  return c;
}

export async function spendStampsTx(tx: Tx, orgId: string, customerId: string) {
  const { stamps } = await getFeatures(orgId, tx);
  if (!stamps.enabled) throw new Error("The stamp card is turned off");
  await lockCustomer(tx, orgId, customerId);
  const card = await stampCard(customerId, stamps.config, tx);
  if (card.ready < 1) throw new Error(`Only ${card.have} of ${card.needed} stamps so far`);
  await tx.insert(schema.stampRedemptions).values({ orgId, customerId, stamps: card.needed });
  await touchCard(tx, customerId);
  return card.reward;
}

export async function claimOfferTx(tx: Tx, orgId: string, customerId: string, offerId: string) {
  if (!(await getFeatures(orgId, tx)).offers.enabled) throw new Error("Offers are turned off");
  await lockCustomer(tx, orgId, customerId);
  const [offer] = await tx
    .select()
    .from(schema.offers)
    .where(and(eq(schema.offers.id, offerId), eq(schema.offers.orgId, orgId), gt(schema.offers.expiresAt, sql`now()`)));
  if (!offer) throw new Error("This offer has ended");
  const R = schema.offerRecipients;
  const [used] = await tx
    .update(R)
    .set({ usedAt: sql`now()` })
    .where(and(eq(R.offerId, offerId), eq(R.customerId, customerId), isNull(R.usedAt)))
    .returning();
  if (!used) throw new Error("This customer already used that offer");
  await touchCard(tx, customerId);
  return offer.title;
}

/** Start or extend a VIP membership after the customer paid at the till. */
export async function sellVipTx(tx: Tx, orgId: string, customerId: string) {
  const { vip } = await getFeatures(orgId, tx);
  if (!vip.enabled) throw new Error("VIP membership is turned off");
  await lockCustomer(tx, orgId, customerId);
  const V = schema.vipMembers;
  const days = vip.config.days;
  const [m] = await tx
    .insert(V)
    .values({ orgId, customerId, expiresAt: sql`now() + make_interval(days => ${days})` as unknown as Date })
    .onConflictDoUpdate({ target: V.customerId, set: { expiresAt: sql`greatest(${V.expiresAt}, now()) + make_interval(days => ${days})` } })
    .returning();
  await touchCard(tx, customerId);
  return { ...vip.config, expiresAt: m!.expiresAt };
}
