import "server-only";
import { and, desc, eq, inArray, isNull, or, sql, type SQL } from "drizzle-orm";
import { db, schema } from "@/db";
import type { SegmentRules } from "@/db/schema";
import { AUDIENCES, isAudienceKey, type AudienceKey } from "@/lib/features";
import type { OfferStats } from "./ai";
import { BUSINESS_TZ, getFeatures, realPurchase } from "./features";
import { deliveryConfigured, sendMessage } from "./messaging";
import { orgHasAccess } from "./platform";
import { segmentWhere } from "./segments";
import { announceOfferOnCard, cardUrl } from "./wallet";

const c = schema.customers;
const R = schema.offerRecipients;

/** "lapsed" (ready-made) or a saved segment's id, into its rules and name. */
export async function resolveAudience(orgId: string, audience: string): Promise<{ label: string; rules: SegmentRules }> {
  if (isAudienceKey(audience)) return AUDIENCES[audience];
  const [s] = /^[0-9a-f-]{36}$/i.test(audience)
    ? await db
        .select()
        .from(schema.segments)
        .where(and(eq(schema.segments.id, audience), eq(schema.segments.orgId, orgId)))
    : [];
  if (!s) throw new Error("Pick who to send it to");
  return { label: s.name, rules: s.rules };
}

/** People who unsubscribed never get offers, not even on their card. */
const audienceWhere = (orgId: string, rules: SegmentRules) => and(segmentWhere(orgId, rules), isNull(c.unsubscribedAt))!;

/** How many people each ready-made group and segment would reach. */
export async function audienceCounts(orgId: string, segments: { id: string; rules: SegmentRules }[]) {
  const groups: [string, SegmentRules][] = [
    ...(Object.keys(AUDIENCES) as AudienceKey[]).map((k): [string, SegmentRules] => [k, AUDIENCES[k].rules]),
    ...segments.map((s): [string, SegmentRules] => [s.id, s.rules]),
  ];
  const rows = await Promise.all(
    groups.map(async ([key, rules]) => {
      const [r] = await db.select({ n: sql<number>`count(*)::int` }).from(c).where(audienceWhere(orgId, rules));
      return [key, r!.n] as const;
    }),
  );
  return Object.fromEntries(rows) as Record<string, number>;
}

export type NewOffer = {
  title: string;
  body: string;
  audience: string;
  /** Days until it ends. */
  days: number;
  viaSms: boolean;
  viaEmail: boolean;
  createdBy: string | null;
};

/** Create an offer and put it on every card in the group. Texts, emails and wallet updates go out in sendPending(). */
export async function createOffer(orgId: string, input: NewOffer) {
  if (!(await getFeatures(orgId)).offers.enabled) throw new Error("Turn on Offers in Features first");
  const title = input.title.trim().slice(0, 60);
  const body = input.body.trim().slice(0, 300);
  if (!title) throw new Error("Say what the deal is, e.g. $5 off this week");
  if (!Number.isInteger(input.days) || input.days < 1 || input.days > 365) throw new Error("Offers can run from 1 to 365 days");
  const can = deliveryConfigured();
  if (input.viaSms && !can.sms) throw new Error("Texting isn't set up yet, so untick Text");
  if (input.viaEmail && !can.email) throw new Error("Email isn't set up yet, so untick Email");
  const { label, rules } = await resolveAudience(orgId, input.audience);

  // Only people something has to go out to are left waiting; the rest just see it on their card.
  const reach: SQL[] = [
    sql`${c.googleWalletAt} is not null`,
    sql`exists (select 1 from ${schema.appleWalletRegistrations} where ${schema.appleWalletRegistrations.customerId} = ${c.id})`,
  ];
  if (input.viaSms) reach.push(sql`(${c.marketingOptIn} and ${c.phone} is not null)`);
  if (input.viaEmail) reach.push(sql`(${c.marketingOptIn} and ${c.email} is not null)`);

  return db.transaction(async (tx) => {
    const [offer] = await tx
      .insert(schema.offers)
      .values({
        orgId,
        title,
        body,
        audience: label,
        viaSms: input.viaSms,
        viaEmail: input.viaEmail,
        expiresAt: sql`now() + make_interval(days => ${input.days})` as unknown as Date,
        createdBy: input.createdBy,
      })
      .returning();
    const res = await tx.execute(
      sql`insert into offer_recipients (offer_id, customer_id, sent_at) select ${offer!.id}::uuid, ${c.id}, case when ${or(...reach)} then null else now() end from ${c} where ${audienceWhere(orgId, rules)}`,
    );
    const people = (res as unknown as { count: number }).count;
    if (!people) throw new Error("Nobody is in that group yet");
    return { offer: offer!, people };
  });
}

/**
 * Send an offer's waiting texts, emails and wallet updates. Stops after `budgetMs`, so a long
 * list is finished by pressing "Keep sending" (or by the daily run). Each person is claimed
 * first, so two runs at once never send twice.
 */
export async function sendPending(offerId: string, budgetMs = 20_000) {
  const [offer] = await db
    .select()
    .from(schema.offers)
    .where(and(eq(schema.offers.id, offerId), sql`${schema.offers.expiresAt} > now()`));
  if (!offer) return;
  const stop = Date.now() + budgetMs;
  while (Date.now() < stop) {
    const batch = await db
      .update(R)
      .set({ sentAt: sql`now()` })
      .where(
        inArray(
          R.id,
          db
            .select({ id: R.id })
            .from(R)
            .where(and(eq(R.offerId, offerId), isNull(R.sentAt)))
            .limit(10)
            .for("update", { skipLocked: true }),
        ),
      )
      .returning({ customerId: R.customerId });
    if (!batch.length) return;
    const customers = await db.select().from(c).where(inArray(c.id, batch.map((b) => b.customerId)));
    await Promise.all(
      customers.map((customer) => sendToOne(offer, customer).catch((e) => console.error("[offers] send failed", customer.id, (e as Error).message))),
    );
  }
}

async function sendToOne(offer: typeof schema.offers.$inferSelect, customer: typeof schema.customers.$inferSelect) {
  if (customer.unsubscribedAt) return;
  await announceOfferOnCard(customer, offer);
  if (!customer.marketingOptIn) return;
  const text = [offer.title, offer.body].filter(Boolean).join(". ");
  const msg = { orgId: offer.orgId, customerId: customer.id, body: `${text}\nShow your card to use it: ${cardUrl(customer.id)}` };
  if (offer.viaSms && customer.phone) await sendMessage({ ...msg, channel: "sms", to: customer.phone, dedupeKey: `offer:sms:${offer.id}:${customer.id}` });
  if (offer.viaEmail && customer.email)
    await sendMessage({ ...msg, channel: "email", to: customer.email, subject: offer.title, dedupeKey: `offer:email:${offer.id}:${customer.id}` });
}

/** Daily run: finish offers that were still sending. */
export async function sendAllPending() {
  const waiting = await db
    .selectDistinct({ id: schema.offers.id, orgId: schema.offers.orgId })
    .from(schema.offers)
    .innerJoin(R, eq(R.offerId, schema.offers.id))
    .where(and(isNull(R.sentAt), sql`${schema.offers.expiresAt} > now()`));
  for (const o of waiting) {
    if ((await getFeatures(o.orgId)).offers.enabled && (await orgHasAccess(o.orgId))) await sendPending(o.id);
  }
}

export async function listOffers(orgId: string) {
  return db
    .select({
      offer: schema.offers,
      live: sql<boolean>`${schema.offers.expiresAt} > now()`,
      people: sql<number>`count(${R.id})::int`,
      used: sql<number>`count(${R.usedAt})::int`,
      waiting: sql<number>`(count(${R.id}) filter (where ${R.sentAt} is null))::int`,
    })
    .from(schema.offers)
    .leftJoin(R, eq(R.offerId, schema.offers.id))
    .where(eq(schema.offers.orgId, orgId))
    .groupBy(schema.offers.id)
    .orderBy(desc(schema.offers.createdAt))
    .limit(50);
}

/** End an offer now. It disappears from cards and can't be used any more. */
export async function endOffer(orgId: string, offerId: string) {
  const [o] = await db
    .update(schema.offers)
    .set({ expiresAt: sql`now()` })
    .where(and(eq(schema.offers.id, offerId), eq(schema.offers.orgId, orgId), sql`${schema.offers.expiresAt} > now()`))
    .returning();
  if (!o) throw new Error("That offer has already ended");
}

/** Totals for the AI offer ideas. Nothing here identifies a customer. */
export async function offerStats(org: typeof schema.organizations.$inferSelect): Promise<OfferStats> {
  const O = schema.orders;
  const dow = sql<number>`extract(dow from ${O.createdAt} at time zone ${sql.raw(`'${BUSINESS_TZ}'`)})::int`;
  const [counts, days, menu, [now]] = await Promise.all([
    audienceCounts(org.id, []),
    db
      .select({ day: dow, n: sql<number>`count(*)::int`, cents: sql<number>`coalesce(sum(${O.subtotalCents} - ${O.discountCents}), 0)::float8` })
      .from(O)
      .where(and(eq(O.orgId, org.id), realPurchase, sql`${O.createdAt} > now() - interval '60 days'`))
      .groupBy(sql`1`),
    db
      .select({ name: schema.menuItems.name })
      .from(schema.menuItems)
      .where(and(eq(schema.menuItems.orgId, org.id), eq(schema.menuItems.active, true)))
      .limit(30),
    db.select({ today: sql<string>`to_char(now() at time zone ${sql.raw(`'${BUSINESS_TZ}'`)}, 'FMDay, FMMonth FMDD')` }).from(sql`(select 1) one`),
  ]);
  const n = days.reduce((s, d) => s + d.n, 0);
  return {
    businessName: org.name,
    brandVoice: org.brandVoice,
    currency: org.currency,
    groups: counts as OfferStats["groups"],
    purchasesByDay: Array.from({ length: 7 }, (_, i) => days.find((d) => d.day === i)?.n ?? 0),
    averageSpendCents: n ? Math.round(days.reduce((s, d) => s + d.cents, 0) / n) : 0,
    menu: menu.map((m) => m.name),
    today: now!.today,
  };
}
