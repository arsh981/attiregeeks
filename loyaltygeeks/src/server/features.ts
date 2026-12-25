import "server-only";
import { and, asc, desc, eq, gt, inArray, isNull, sql } from "drizzle-orm";
import { db, schema, type Tx } from "@/db";
import {
  challengeGoal,
  combinedBonusPct,
  doublePointsText,
  isBirthday,
  localDate,
  pointsMultiplier,
  resolveFeatures,
  weekStreak,
  type FeatureConfigs,
  type FeatureKey,
  type Features,
} from "@/lib/features";
import { formatMoney, tierFor } from "@/lib/loyalty";

/** Reading the optional features: which are on, and what they mean for one customer. Changes are in extras.ts. */

export const BUSINESS_TZ = process.env.BUSINESS_TIME_ZONE || "America/Vancouver";

type Db = Tx | typeof db;
type Org = typeof schema.organizations.$inferSelect;
type Customer = typeof schema.customers.$inferSelect;

export async function getFeatures(orgId: string, tx: Db = db): Promise<Features> {
  return resolveFeatures(await tx.select().from(schema.loyaltyFeatures).where(eq(schema.loyaltyFeatures.orgId, orgId)));
}

export async function setFeatureEnabled(orgId: string, key: FeatureKey, enabled: boolean) {
  await db
    .insert(schema.loyaltyFeatures)
    .values({ orgId, key, enabled })
    .onConflictDoUpdate({
      target: [schema.loyaltyFeatures.orgId, schema.loyaltyFeatures.key],
      set: { enabled, updatedAt: sql`now()` },
    });
  // Stamps count from the first time the card is switched on, so old purchases don't fill it.
  if (key === "stamps" && enabled) {
    const { stamps } = await getFeatures(orgId);
    if (!stamps.config.startedAt) await saveFeatureConfig(orgId, "stamps", { ...stamps.config, startedAt: new Date().toISOString() });
  }
}

/** Save a feature's settings without switching it on or off. */
export async function saveFeatureConfig<K extends FeatureKey>(orgId: string, key: K, config: FeatureConfigs[K]) {
  await db
    .insert(schema.loyaltyFeatures)
    .values({ orgId, key, config })
    .onConflictDoUpdate({
      target: [schema.loyaltyFeatures.orgId, schema.loyaltyFeatures.key],
      set: { config, updatedAt: sql`now()` },
    });
}

// ---------- Purchases ----------

const O = schema.orders;
/** What the customer paid for goods, before tax. */
const netCents = sql`(${O.subtotalCents} - ${O.discountCents})`;
/** Purchases that really happened: handed over or paid, and not cancelled or refunded. */
export const realPurchase = sql`(${O.status} = 'completed' or (${O.paymentStatus} = 'paid' and ${O.status} <> 'cancelled')) and ${O.paymentStatus} not in ('pending', 'failed', 'refunded') and ${netCents} > 0`;

const localTime = (col: unknown) => sql`(${col} at time zone ${sql.raw(`'${BUSINESS_TZ.replace(/'/g, "")}'`)})`;
export const monthOf = (col: unknown) => sql<string>`date_trunc('month', ${localTime(col)})::date::text`;
export const weekOf = (col: unknown) => sql<string>`date_trunc('week', ${localTime(col)})::date::text`;

// ---------- VIP ----------

/** The membership, if it's paid up right now. */
export async function activeVip(customerId: string, tx: Db = db) {
  const [v] = await tx
    .select()
    .from(schema.vipMembers)
    .where(and(eq(schema.vipMembers.customerId, customerId), gt(schema.vipMembers.expiresAt, sql`now()`)));
  return v ?? null;
}

/** Extra points percentage for this customer at this moment: tier, VIP and double points together. */
export async function earnBonusPct(tx: Db, org: Pick<Org, "id" | "tiers">, customer: Pick<Customer, "id" | "lifetimePoints">, at = new Date()) {
  const features = await getFeatures(org.id, tx);
  const tierPct = tierFor(customer.lifetimePoints, org.tiers).tier?.bonusPct ?? 0;
  const vipPct = features.vip.enabled && (await activeVip(customer.id, tx)) ? features.vip.config.bonusPct : 0;
  return combinedBonusPct(tierPct, vipPct, pointsMultiplier(features.double_points, at, BUSINESS_TZ));
}

// ---------- Stamps ----------

export type StampCard = { have: number; needed: number; reward: string; ready: number };

/** Stamps on the customer's card: one per qualifying purchase, minus the ones already used. */
export async function stampCard(customerId: string, config: FeatureConfigs["stamps"], tx: Db = db): Promise<StampCard> {
  const base = { needed: config.needed, reward: config.reward };
  if (!config.startedAt) return { ...base, have: 0, ready: 0 };
  const [[earned], [used]] = await Promise.all([
    tx
      .select({ n: sql<number>`count(*)::int` })
      .from(O)
      .where(and(eq(O.customerId, customerId), realPurchase, sql`${netCents} >= ${config.minSpendCents}`, sql`${O.createdAt} >= ${config.startedAt}::timestamptz`)),
    tx
      .select({ n: sql<number>`coalesce(sum(${schema.stampRedemptions.stamps}), 0)::int` })
      .from(schema.stampRedemptions)
      .where(eq(schema.stampRedemptions.customerId, customerId)),
  ]);
  const have = Math.max(0, earned!.n - used!.n);
  return { ...base, have, ready: Math.floor(have / config.needed) };
}

// ---------- Birthday discount ----------

/** Written on the staff activity row, whose clientRef is unique: one birthday discount per customer per year. */
export const birthdayRef = (customerId: string, today: string) => `birthday:${today.slice(0, 4)}:${customerId}`;

/** Can this customer have the birthday discount today: is it their birthday, and is it still unused? */
export async function birthdayReady(customer: Pick<Customer, "id" | "birthday">, tx: Db = db, now = new Date()) {
  const today = localDate(now, BUSINESS_TZ);
  if (!isBirthday(customer.birthday, today)) return false;
  const A = schema.staffActions;
  const [used] = await tx.select({ id: A.id }).from(A).where(eq(A.clientRef, birthdayRef(customer.id, today)));
  return !used;
}

// ---------- Challenges ----------

export type Challenge = typeof schema.challenges.$inferSelect;
export type ChallengeProgress = { challenge: Challenge; have: number; done: boolean; period: string };

export async function listChallenges(orgId: string, tx: Db = db) {
  return tx
    .select()
    .from(schema.challenges)
    .where(and(eq(schema.challenges.orgId, orgId), eq(schema.challenges.active, true)))
    .orderBy(asc(schema.challenges.createdAt));
}

/** Where a customer stands on each running challenge. Purchases before a challenge was added don't count. */
export async function challengeProgress(orgId: string, customerId: string, tx: Db = db): Promise<ChallengeProgress[]> {
  const list = await listChallenges(orgId, tx);
  if (!list.length) return [];
  const [now] = await tx.select({ month: monthOf(sql`now()`), week: weekOf(sql`now()`) }).from(sql`(select 1) one`);
  const C = schema.challengeCompletions;
  const done = await tx
    .select({ challengeId: C.challengeId, period: C.period })
    .from(C)
    .where(and(eq(C.customerId, customerId), inArray(C.challengeId, list.map((c) => c.id))))
    .orderBy(desc(C.period));
  const out: ChallengeProgress[] = [];
  for (const challenge of list) {
    const mine = and(eq(O.customerId, customerId), realPurchase, sql`${O.createdAt} >= (select created_at from challenges where id = ${challenge.id})`);
    if (challenge.kind === "streak") {
      const last = done.find((d) => d.challengeId === challenge.id)?.period;
      if (last === now!.week) {
        out.push({ challenge, have: challenge.target, done: true, period: now!.week });
        continue;
      }
      // A finished streak starts over the week after.
      const weeks = await tx
        .selectDistinct({ w: weekOf(O.createdAt) })
        .from(O)
        .where(and(mine, last ? sql`${weekOf(O.createdAt)} > ${last}` : undefined));
      const list = weeks.map((w) => w.w);
      const prev = new Date(`${now!.week}T00:00:00Z`);
      prev.setUTCDate(prev.getUTCDate() - 7);
      // This week isn't over, so a streak that ran to last week is still alive.
      const have = weekStreak(list, now!.week) || weekStreak(list, prev.toISOString().slice(0, 10));
      out.push({ challenge, have: Math.min(have, challenge.target), done: false, period: now!.week });
      continue;
    }
    const [r] = await tx
      .select({
        days: sql<number>`count(distinct ${localTime(O.createdAt)}::date)::int`,
        spent: sql<number>`coalesce(sum(${netCents}), 0)::int`,
      })
      .from(O)
      .where(and(mine, sql`${monthOf(O.createdAt)} = ${now!.month}`));
    out.push({
      challenge,
      have: Math.min(challenge.kind === "visits" ? r!.days : r!.spent, challenge.target),
      done: done.some((d) => d.challengeId === challenge.id && d.period === now!.month),
      period: now!.month,
    });
  }
  return out;
}

// ---------- Offers ----------

export type OpenOffer = { id: string; title: string; body: string; expiresAt: Date };

/** Offers this customer was sent and can still use, newest first. */
export async function openOffers(customerId: string, tx: Db = db): Promise<OpenOffer[]> {
  const R = schema.offerRecipients;
  return tx
    .select({ id: schema.offers.id, title: schema.offers.title, body: schema.offers.body, expiresAt: schema.offers.expiresAt })
    .from(R)
    .innerJoin(schema.offers, eq(schema.offers.id, R.offerId))
    .where(and(eq(R.customerId, customerId), isNull(R.usedAt), gt(schema.offers.expiresAt, sql`now()`)))
    .orderBy(desc(schema.offers.createdAt));
}

export const shortDate = (d: Date) => d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: BUSINESS_TZ });

// ---------- Everything for one customer's card ----------

export type CardExtras = {
  /** Null when the feature is off, so nothing about it is shown. */
  offers: OpenOffer[] | null;
  stamps: StampCard | null;
  vip: { name: string; perk: string; bonusPct: number; expiresAt: Date | null } | null;
  /** ready: it's their birthday today and they haven't used it yet. */
  birthday: { percent: number; ready: boolean } | null;
  challenges: { id: string; name: string; goal: string; have: number; target: number; done: boolean; points: number; label: string }[];
  referral: { referrerPoints: number; friendPoints: number } | null;
  /** "2x points on Tuesday", and whether it's running right now. */
  boost: { text: string; now: boolean } | null;
  nearby: { message: string; places: { lat: number; lng: number }[] } | null;
};

export function nearbyExtras(f: Features["nearby"]): CardExtras["nearby"] {
  const places = Object.values(f.config.places);
  // Both wallets take at most ten places.
  return f.enabled && places.length ? { message: f.config.message, places: places.slice(0, 10) } : null;
}

export async function getCardExtras(org: Org, customer: Customer): Promise<CardExtras> {
  const f = await getFeatures(org.id);
  const money = (c: number) => formatMoney(c, org.currency);
  const [offers, stamps, vip, progress, birthday] = await Promise.all([
    f.offers.enabled ? openOffers(customer.id) : null,
    f.stamps.enabled ? stampCard(customer.id, f.stamps.config) : null,
    f.vip.enabled ? activeVip(customer.id) : null,
    f.challenges.enabled ? challengeProgress(org.id, customer.id) : [],
    f.birthday.enabled ? birthdayReady(customer) : null,
  ]);
  const { name, perk, bonusPct } = f.vip.config;
  return {
    offers,
    stamps,
    vip: f.vip.enabled ? { name, perk, bonusPct, expiresAt: vip?.expiresAt ?? null } : null,
    birthday: birthday === null ? null : { percent: f.birthday.config.percent, ready: birthday },
    challenges: progress.map(({ challenge: c, have, done }) => ({
      id: c.id,
      name: c.name,
      goal: challengeGoal(c, money),
      have,
      target: c.target,
      done,
      points: c.bonusPoints,
      label: done ? "Done" : c.kind === "spend" ? `${money(have)} of ${money(c.target)}` : `${have} of ${c.target}`,
    })),
    referral: f.referrals.enabled ? { referrerPoints: f.referrals.config.referrerPoints, friendPoints: f.referrals.config.friendPoints } : null,
    boost: f.double_points.enabled
      ? { text: doublePointsText(f.double_points.config), now: pointsMultiplier(f.double_points, new Date(), BUSINESS_TZ) > 1 }
      : null,
    nearby: nearbyExtras(f.nearby),
  };
}
