import "server-only";
import { randomInt } from "node:crypto";
import { and, desc, eq, gt, gte, inArray, sql, type SQL } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import { db, schema, type Tx } from "@/db";
import { isBirthday, localDate } from "@/lib/features";
import { formatMoney, withBonusPct } from "@/lib/loyalty";
import { normalizeGiftCode } from "@/lib/scan";
import { applyPoints, recordVisit } from "./customers";
import { inStoreSaleTx, redeemTx, setOrderStatusTx } from "./orders";
import { claimOfferTx, sellVipTx, spendStampsTx } from "./extras";
import { birthdayRef, BUSINESS_TZ, earnBonusPct, getFeatures } from "./features";
import { REVIEW_COOLDOWN_DAYS, sendReviewRequest } from "./reviews";
import { deliveryConfigured, reachableBy } from "./messaging";

/** Who is acting, for which business and at which location. */
export type Actor = { orgId: string; userId: string | null; locationId: string; /** Business currency, for messages. */ currency?: string };

/** Extra details for scans that were queued offline and synced later. */
export type SyncMeta = {
  /** Unique id made on the phone, so syncing the same scan twice only counts once. */
  clientRef?: string | null;
  offline?: boolean;
  /** When the scan happened on the phone (ISO time). */
  at?: string | null;
};

export type StaffAction = (typeof schema.staffActionEnum.enumValues)[number];

export const ACTION_LABELS: Record<StaffAction, string> = {
  purchase: "Purchase",
  visit: "Visit check-in",
  redeem: "Reward redeemed",
  gift_sell: "Gift card sold",
  gift_spend: "Gift card spent",
  credit_add: "Store credit added",
  credit_spend: "Store credit spent",
  review_request: "Review request",
  offer_use: "Offer used",
  stamp_redeem: "Stamp card reward",
  vip_sell: "VIP membership sold",
};

const A = schema.staffActions;

/** Largest single amount staff can enter at the till: catches typos like 12500 for 125.00. */
export const MAX_TILL_CENTS = 5_000_00;
/** One review request per customer in this many days. */
/** Receipt photos are downscaled on the phone; this caps the base64 payload (~450 KB image). */
const MAX_RECEIPT_CHARS = 600_000;

export class DuplicateScan extends Error {
  constructor() {
    super("Already synced");
  }
}

/** "data:image/jpeg;base64,..." -> parts, or null when empty. Throws on anything that isn't a small image. */
export function parseReceipt(dataUrl: string | null | undefined) {
  if (!dataUrl) return null;
  const m = /^data:(image\/(?:jpeg|webp|png));base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  if (!m) throw new Error("The receipt photo didn't come through. Take it again");
  if (m[2]!.length > MAX_RECEIPT_CHARS) throw new Error("The receipt photo is too large. Take it again");
  return { mime: m[1]!, data: m[2]! };
}

function checkAmount(cents: number | null | undefined, what = "amount") {
  if (!cents || !Number.isInteger(cents) || cents <= 0) throw new Error(`Enter the ${what}`);
  if (cents > MAX_TILL_CENTS) throw new Error("That amount looks too high. Check it and try again");
  return cents;
}

/** Offline scans keep the time they happened, within the last week. */
function happenedAt(at: string | null | undefined) {
  if (!at) return undefined;
  const t = new Date(at).getTime();
  if (!Number.isFinite(t)) return undefined;
  const now = Date.now();
  if (t > now + 5 * 60_000 || t < now - 7 * 86400_000) return undefined;
  return new Date(t);
}

/** Write the shift log row first so a repeated clientRef stops the whole action. */
async function begin(
  tx: Tx,
  actor: Actor,
  action: StaffAction,
  extra: { customerId?: string | null; giftCardId?: string | null; meta?: SyncMeta },
) {
  const rows = await tx
    .insert(schema.staffActions)
    .values({
      orgId: actor.orgId,
      locationId: actor.locationId,
      userId: actor.userId,
      customerId: extra.customerId ?? null,
      giftCardId: extra.giftCardId ?? null,
      action,
      clientRef: extra.meta?.clientRef || null,
      offline: !!extra.meta?.offline,
      createdAt: happenedAt(extra.meta?.at),
    })
    .onConflictDoNothing({ target: schema.staffActions.clientRef })
    .returning({ id: schema.staffActions.id });
  if (!rows.length) throw new DuplicateScan();
  return rows[0]!.id;
}

async function finish(
  tx: Tx,
  id: string,
  patch: Partial<Pick<typeof schema.staffActions.$inferInsert, "points" | "amountCents" | "note" | "orderId" | "giftCardId">>,
  receipt?: { mime: string; data: string } | null,
  orgId?: string,
) {
  await tx
    .update(schema.staffActions)
    .set({ ...patch, hasReceipt: !!receipt })
    .where(eq(schema.staffActions.id, id));
  if (receipt && orgId) await tx.insert(schema.receiptPhotos).values({ actionId: id, orgId, ...receipt });
}

async function loadOrg(tx: Tx, orgId: string) {
  const [org] = await tx.select().from(schema.organizations).where(eq(schema.organizations.id, orgId));
  if (!org) throw new Error("Business not found");
  return org;
}

async function loadCustomer(tx: Tx, orgId: string, customerId: string, lock = false) {
  const q = tx
    .select()
    .from(schema.customers)
    .where(and(eq(schema.customers.id, customerId), eq(schema.customers.orgId, orgId)));
  const [c] = lock ? await q.for("update") : await q;
  if (!c) throw new Error("Customer not found");
  return c;
}

/** Runs an action; a repeated offline sync returns { duplicate: true } instead of counting twice. */
async function run<T>(fn: (tx: Tx) => Promise<T>): Promise<T | { duplicate: true }> {
  try {
    return await db.transaction(fn);
  } catch (e) {
    if (e instanceof DuplicateScan) return { duplicate: true };
    throw e;
  }
}

export const isDuplicate = (r: unknown): r is { duplicate: true } =>
  typeof r === "object" && r !== null && "duplicate" in r && (r as { duplicate: unknown }).duplicate === true;

// ---------- Points ----------

/** Points for a purchase amount, with an optional receipt photo (required if the business says so). */
export async function staffPurchase(
  actor: Actor,
  input: { customerId: string; amountCents: number | null; receipt?: string | null } & SyncMeta,
) {
  const amountCents = checkAmount(input.amountCents, "sale amount");
  const receipt = parseReceipt(input.receipt);
  return run(async (tx) => {
    const org = await loadOrg(tx, actor.orgId);
    if (org.requireReceiptPhoto && !receipt) throw new Error("Take a photo of the receipt first");
    const id = await begin(tx, actor, "purchase", { customerId: input.customerId, meta: input });
    const r = await inStoreSaleTx(tx, { orgId: actor.orgId, locationId: actor.locationId, amountCents, customer: { id: input.customerId }, at: happenedAt(input.at) });
    await finish(tx, id, { points: r.points, amountCents, orderId: r.order.id }, receipt, actor.orgId);
    return { points: r.points, amountCents };
  });
}

/** One-tap visit check-in: fixed points per visit (punch-card style), once per cooldown window. */
export async function staffVisit(actor: Actor, input: { customerId: string; receipt?: string | null } & SyncMeta) {
  const receipt = parseReceipt(input.receipt);
  return run(async (tx) => {
    const org = await loadOrg(tx, actor.orgId);
    if (org.visitPoints <= 0) throw new Error("Visit check-ins are turned off for this business");
    const c = await loadCustomer(tx, actor.orgId, input.customerId, true);
    if (org.visitCooldownHours > 0) {
      const [last] = await tx
        .select({ mins: sql<number>`floor(extract(epoch from now() - ${schema.staffActions.createdAt}) / 60)::int` })
        .from(schema.staffActions)
        .where(
          and(
            eq(schema.staffActions.customerId, c.id),
            eq(schema.staffActions.action, "visit"),
            eq(schema.staffActions.status, "done"),
            gt(schema.staffActions.createdAt, sql`now() - make_interval(hours => ${org.visitCooldownHours})`),
          ),
        )
        .orderBy(desc(schema.staffActions.createdAt))
        .limit(1);
      if (last) {
        const m = Math.max(0, last.mins);
        throw new Error(`Already checked in ${m < 60 ? `${m} min` : `${Math.floor(m / 60)} h`} ago. One check-in every ${org.visitCooldownHours} h`);
      }
    }
    const id = await begin(tx, actor, "visit", { customerId: c.id, meta: input });
    const points = withBonusPct(org.visitPoints, await earnBonusPct(tx, org, c, happenedAt(input.at)));
    await applyPoints(tx, { orgId: org.id, customerId: c.id, points, type: "earn", locationId: actor.locationId, note: "Visit check-in" });
    await recordVisit(tx, c.id, 0);
    await finish(tx, id, { points }, receipt, actor.orgId);
    return { points };
  });
}

/** Who is taking points back. locationScope null = every location. */
export type Decider = { orgId: string; userId: string; locationScope: string | null };

/**
 * Undo a purchase or check-in added by mistake: by its shift log entry, or by its order (which
 * also covers purchases typed in on the dashboard). `short` is how many points couldn't come off
 * because the customer already spent them: a balance never goes below 0.
 */
export async function takeBackPoints(by: Decider, what: { actionId: string } | { orderId: string }): Promise<{ taken: number; short: number }> {
  const O = schema.orders;
  const C = schema.customers;
  return db.transaction(async (tx) => {
    const [a] = await tx
      .select()
      .from(A)
      .where(and(eq(A.orgId, by.orgId), "actionId" in what ? eq(A.id, what.actionId) : and(eq(A.orderId, what.orderId), eq(A.action, "purchase"))))
      .for("update");
    if ("actionId" in what && !a) throw new Error("That entry isn't there any more");
    if (a?.status === "reversed") throw new Error("These points were already taken back");
    if (a && a.action !== "purchase" && a.action !== "visit") throw new Error("Only purchases and check-ins can be taken back");

    const orderId = "orderId" in what ? what.orderId : a!.orderId;
    const [order] = orderId ? await tx.select().from(O).where(and(eq(O.id, orderId), eq(O.orgId, by.orgId))).for("update") : [];
    if ("orderId" in what && !order) throw new Error("That sale isn't there any more");
    if (order && (order.channel !== "in_store" || order.status !== "completed")) throw new Error("This sale can't be taken back here");
    if (order) {
      const [clover] = await tx.select({ id: schema.cloverOrders.id }).from(schema.cloverOrders).where(eq(schema.cloverOrders.orderId, order.id)).limit(1);
      if (clover) throw new Error("This sale came from Clover. Refund it there and the points come off by themselves");
    }
    const sale = order
      ? { locationId: order.locationId, customerId: order.customerId, points: order.pointsEarned, spentCents: order.totalCents }
      : { locationId: a!.locationId, customerId: a!.customerId, points: a!.points, spentCents: 0 };
    if (by.locationScope && sale.locationId !== by.locationScope) throw new Error("You don't have access to this location");
    if (!sale.customerId) throw new Error("This customer was deleted");

    const before = await loadCustomer(tx, by.orgId, sale.customerId, true);
    if (order) await setOrderStatusTx(tx, by.orgId, order.id, "cancelled");
    else {
      const points = -Math.min(sale.points, Math.max(0, before.pointsBalance));
      await applyPoints(tx, { orgId: by.orgId, customerId: before.id, points, type: "adjust", locationId: sale.locationId, note: "Check-in taken back" });
    }
    const [after] = await tx
      .update(C)
      .set({
        lifetimePoints: sql`greatest(0, ${C.lifetimePoints} - ${sale.points})`,
        totalSpentCents: sql`greatest(0, ${C.totalSpentCents} - ${sale.spentCents})`,
        visitCount: sql`greatest(0, ${C.visitCount} - 1)`,
        walletUpdatedAt: sql`now()`,
      })
      .where(eq(C.id, before.id))
      .returning({ balance: C.pointsBalance });
    if (a) await tx.update(A).set({ status: "reversed", decidedBy: by.userId, decidedAt: sql`now()` }).where(eq(A.id, a.id));
    const taken = before.pointsBalance - after!.balance;
    return { taken, short: Math.max(0, sale.points - taken) };
  });
}

/** What to tell the manager afterwards. */
export function takenBackMessage(r: { taken: number; short: number }) {
  const n = (v: number) => v.toLocaleString("en-US");
  return `${n(r.taken)} points taken back${r.short ? `. The other ${n(r.short)} were already spent` : ""}`;
}

export async function staffRedeem(actor: Actor, input: { customerId: string; rewardId?: string | null }) {
  return run(async (tx) => {
    const id = await begin(tx, actor, "redeem", { customerId: input.customerId });
    const r = await redeemTx(tx, { orgId: actor.orgId, locationId: actor.locationId, customerId: input.customerId, rewardId: input.rewardId });
    await finish(tx, id, { points: -r.cost, note: r.note });
    return r;
  });
}

// ---------- Optional features (see features.ts) ----------

/** Mark a customer's offer as used. Staff take the discount off at their own till. */
export async function staffUseOffer(actor: Actor, input: { customerId: string; offerId: string }) {
  return db.transaction(async (tx) => {
    const id = await begin(tx, actor, "offer_use", { customerId: input.customerId });
    const note = await claimOfferTx(tx, actor.orgId, input.customerId, input.offerId);
    await finish(tx, id, { note });
    return note;
  });
}

/** Use the birthday discount: only on the day, once a year. Staff take it off at their own till. */
export async function staffUseBirthday(actor: Actor, input: { customerId: string }, now = new Date()) {
  const r = await run(async (tx) => {
    const { birthday } = await getFeatures(actor.orgId, tx);
    if (!birthday.enabled) throw new Error("The birthday discount is turned off");
    const c = await loadCustomer(tx, actor.orgId, input.customerId);
    const today = localDate(now, BUSINESS_TZ);
    if (!isBirthday(c.birthday, today)) throw new Error("It isn't this customer's birthday today");
    const id = await begin(tx, actor, "offer_use", { customerId: c.id, meta: { clientRef: birthdayRef(c.id, today) } });
    const { percent } = birthday.config;
    await finish(tx, id, { note: `Birthday: ${percent}% off` });
    return { percent };
  });
  if (isDuplicate(r)) throw new Error("This customer already used their birthday discount this year");
  return r.percent;
}

/** Hand over the free item for a full stamp card. */
export async function staffUseStamps(actor: Actor, input: { customerId: string }) {
  return db.transaction(async (tx) => {
    const id = await begin(tx, actor, "stamp_redeem", { customerId: input.customerId });
    const note = await spendStampsTx(tx, actor.orgId, input.customerId);
    await finish(tx, id, { note });
    return note;
  });
}

/** Start or renew a VIP membership, after taking payment at the till. */
export async function staffSellVip(actor: Actor, input: { customerId: string }) {
  return db.transaction(async (tx) => {
    const id = await begin(tx, actor, "vip_sell", { customerId: input.customerId });
    const vip = await sellVipTx(tx, actor.orgId, input.customerId);
    await finish(tx, id, { amountCents: vip.priceCents, note: `${vip.name}, ${vip.days} days` });
    return vip;
  });
}

// ---------- Gift cards ----------

const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function newGiftCode() {
  let s = "";
  for (let i = 0; i < 12; i++) s += CODE_CHARS[randomInt(CODE_CHARS.length)];
  return normalizeGiftCode(s)!;
}

export async function findGiftCard(orgId: string, rawCode: string) {
  const code = normalizeGiftCode(rawCode);
  if (!code) return null;
  const [g] = await db
    .select()
    .from(schema.giftCards)
    .where(and(eq(schema.giftCards.orgId, orgId), eq(schema.giftCards.code, code)));
  return g ?? null;
}

/** Sell (issue) a new gift card. Optionally linked to a customer so it shows on their profile. */
export async function sellGiftCard(actor: Actor, input: { amountCents: number | null; customerId?: string | null }) {
  const amountCents = checkAmount(input.amountCents, "gift card amount");
  return db.transaction(async (tx) => {
    if (input.customerId) await loadCustomer(tx, actor.orgId, input.customerId);
    const id = await begin(tx, actor, "gift_sell", { customerId: input.customerId });
    let card: typeof schema.giftCards.$inferSelect | undefined;
    for (let i = 0; i < 5 && !card; i++) {
      [card] = await tx
        .insert(schema.giftCards)
        .values({
          orgId: actor.orgId,
          code: newGiftCode(),
          initialCents: amountCents,
          balanceCents: amountCents,
          customerId: input.customerId ?? null,
          locationId: actor.locationId,
          issuedBy: actor.userId,
        })
        .onConflictDoNothing()
        .returning();
    }
    if (!card) throw new Error("Couldn't make a gift card code. Try again");
    await finish(tx, id, { amountCents, giftCardId: card.id, note: card.code });
    return card;
  });
}

/** Take money off a gift card at the till. Fails if the card is short, without spending anything. */
export async function spendGiftCard(actor: Actor, input: { code: string; amountCents: number | null }) {
  const amountCents = checkAmount(input.amountCents);
  const code = normalizeGiftCode(input.code);
  if (!code) throw new Error("Enter the gift card code");
  return db.transaction(async (tx) => {
    const [g] = await tx
      .select()
      .from(schema.giftCards)
      .where(and(eq(schema.giftCards.orgId, actor.orgId), eq(schema.giftCards.code, code)))
      .for("update");
    if (!g) throw new Error("No gift card with that code");
    if (g.disabledAt) throw new Error("This gift card was cancelled");
    if (g.balanceCents < amountCents) throw new Error(`Only ${money(g.balanceCents, actor.currency)} left on this card`);
    const id = await begin(tx, actor, "gift_spend", { customerId: g.customerId, giftCardId: g.id });
    const [after] = await tx
      .update(schema.giftCards)
      .set({ balanceCents: sql`${schema.giftCards.balanceCents} - ${amountCents}` })
      .where(eq(schema.giftCards.id, g.id))
      .returning();
    await finish(tx, id, { amountCents: -amountCents, note: g.code });
    return after!;
  });
}

export async function cancelGiftCard(orgId: string, giftCardId: string) {
  await db
    .update(schema.giftCards)
    .set({ disabledAt: sql`now()` })
    .where(and(eq(schema.giftCards.id, giftCardId), eq(schema.giftCards.orgId, orgId)));
}

// ---------- Store credit ----------

export async function addStoreCredit(actor: Actor, input: { customerId: string; amountCents: number | null; note?: string | null }) {
  const amountCents = checkAmount(input.amountCents, "credit amount");
  return db.transaction(async (tx) => {
    await loadCustomer(tx, actor.orgId, input.customerId, true);
    const id = await begin(tx, actor, "credit_add", { customerId: input.customerId });
    const [c] = await tx
      .update(schema.customers)
      .set({ creditCents: sql`${schema.customers.creditCents} + ${amountCents}` })
      .where(eq(schema.customers.id, input.customerId))
      .returning({ creditCents: schema.customers.creditCents });
    await finish(tx, id, { amountCents, note: input.note?.slice(0, 140) || null });
    return c!.creditCents;
  });
}

export async function spendStoreCredit(actor: Actor, input: { customerId: string; amountCents: number | null }) {
  const amountCents = checkAmount(input.amountCents);
  return db.transaction(async (tx) => {
    const c = await loadCustomer(tx, actor.orgId, input.customerId, true);
    if (c.creditCents < amountCents) throw new Error(`Only ${money(c.creditCents, actor.currency)} store credit available`);
    const id = await begin(tx, actor, "credit_spend", { customerId: c.id });
    const [after] = await tx
      .update(schema.customers)
      .set({ creditCents: sql`${schema.customers.creditCents} - ${amountCents}` })
      .where(eq(schema.customers.id, c.id))
      .returning({ creditCents: schema.customers.creditCents });
    await finish(tx, id, { amountCents: -amountCents });
    return after!.creditCents;
  });
}

// ---------- Review requests ----------

/** Can staff ask this customer for a review right now? */
export async function reviewAskStatus(orgId: string, customerId: string) {
  const [c] = await db
    .select({ phone: schema.customers.phone, email: schema.customers.email, unsub: schema.customers.unsubscribedAt })
    .from(schema.customers)
    .where(and(eq(schema.customers.id, customerId), eq(schema.customers.orgId, orgId)));
  if (!c) return { ok: false as const, reason: "Customer not found" };
  if (!c.phone && !c.email) return { ok: false as const, reason: "No phone or email on file" };
  if (c.unsub) return { ok: false as const, reason: "Unsubscribed from messages" };
  const [recent] = await db
    .select({ days: sql<number>`floor(extract(epoch from now() - ${schema.reviewRequests.createdAt}) / 86400)::int` })
    .from(schema.reviewRequests)
    .where(
      and(
        eq(schema.reviewRequests.customerId, customerId),
        gt(schema.reviewRequests.createdAt, sql`now() - make_interval(days => ${REVIEW_COOLDOWN_DAYS})`),
      ),
    )
    .orderBy(desc(schema.reviewRequests.createdAt))
    .limit(1);
  if (recent) return { ok: false as const, reason: recent.days < 1 ? "Asked today" : `Asked ${recent.days} days ago` };
  return { ok: true as const, channel: (reachableBy(c, "sms") ?? (c.phone ? "sms" : "email")) === "sms" ? ("text" as const) : ("email" as const) };
}

export async function staffReviewRequest(actor: Actor, input: { customerId: string }) {
  const status = await reviewAskStatus(actor.orgId, input.customerId);
  if (!status.ok) throw new Error(`Can't ask for a review: ${status.reason.toLowerCase()}`);
  if (!deliveryConfigured()[status.channel === "text" ? "sms" : "email"])
    throw new Error(`Not sent: ${status.channel === "text" ? "texting" : "email"} isn't set up yet`);
  const sent = await sendReviewRequest({ orgId: actor.orgId, customerId: input.customerId, locationId: actor.locationId });
  if (!sent) throw new Error("Not sent: this customer unsubscribed from messages");
  await db.insert(schema.staffActions).values({
    orgId: actor.orgId,
    locationId: actor.locationId,
    userId: actor.userId,
    customerId: input.customerId,
    action: "review_request",
    note: `Sent by ${status.channel}`,
  });
  return status.channel;
}

// ---------- Shift log and reports ----------

export type ActivityFilter = {
  orgId: string;
  /** Limit to one location (also used for staff tied to one location). */
  locationId?: string | null;
  userId?: string | null;
  actions?: StaffAction[];
  /** Only the last N days (1 = today's shift window of 24 h). */
  days?: number;
  customerId?: string | null;
  giftCardId?: string | null;
  limit?: number;
};

/** Totals leave out what a manager took back. */
const counted = (f: ActivityFilter) => and(where(f), eq(A.status, "done"));

function where(f: ActivityFilter) {
  const w: SQL[] = [eq(schema.staffActions.orgId, f.orgId)];
  if (f.locationId) w.push(eq(schema.staffActions.locationId, f.locationId));
  if (f.userId) w.push(eq(schema.staffActions.userId, f.userId));
  if (f.customerId) w.push(eq(schema.staffActions.customerId, f.customerId));
  if (f.giftCardId) w.push(eq(schema.staffActions.giftCardId, f.giftCardId));
  if (f.actions?.length) w.push(inArray(schema.staffActions.action, f.actions));
  if (f.days) w.push(gte(schema.staffActions.createdAt, sql`now() - make_interval(days => ${f.days})`));
  return and(...w);
}

/** Newest first, with who did it, for whom and where. */
export async function listActivity(f: ActivityFilter) {
  return db
    .select({
      id: schema.staffActions.id,
      action: schema.staffActions.action,
      points: schema.staffActions.points,
      amountCents: schema.staffActions.amountCents,
      note: schema.staffActions.note,
      hasReceipt: schema.staffActions.hasReceipt,
      offline: schema.staffActions.offline,
      status: schema.staffActions.status,
      orderId: schema.staffActions.orderId,
      locationId: schema.staffActions.locationId,
      createdAt: schema.staffActions.createdAt,
      customerId: schema.staffActions.customerId,
      customerName: sql<string | null>`coalesce(${schema.customers.name}, ${schema.customers.phone}, ${schema.customers.email})`,
      staffName: schema.users.name,
      locationName: schema.locations.name,
    })
    .from(schema.staffActions)
    .leftJoin(schema.customers, eq(schema.customers.id, schema.staffActions.customerId))
    .leftJoin(schema.users, eq(schema.users.id, schema.staffActions.userId))
    .leftJoin(schema.locations, eq(schema.locations.id, schema.staffActions.locationId))
    .where(where(f))
    .orderBy(desc(schema.staffActions.createdAt))
    .limit(f.limit ?? 100);
}

const sumIf = (cond: SQL, col: AnyPgColumn) => sql<number>`coalesce(sum(${col}) filter (where ${cond}), 0)::int`;
const countIf = (cond: SQL) => sql<number>`(count(*) filter (where ${cond}))::int`;

function totalsSelect() {
  return {
    actions: sql<number>`count(*)::int`,
    pointsGiven: sumIf(sql`${A.points} > 0`, A.points),
    pointsRedeemed: sql<number>`coalesce(-sum(${A.points}) filter (where ${A.points} < 0), 0)::int`,
    salesCents: sumIf(sql`${A.action} = 'purchase'`, A.amountCents),
    purchases: countIf(sql`${A.action} = 'purchase'`),
    visits: countIf(sql`${A.action} = 'visit'`),
    redeems: countIf(sql`${A.action} = 'redeem'`),
    receipts: countIf(sql`${A.hasReceipt}`),
    giftSoldCents: sumIf(sql`${A.action} = 'gift_sell'`, A.amountCents),
    giftSpentCents: sql<number>`coalesce(-sum(${A.amountCents}) filter (where ${A.action} = 'gift_spend'), 0)::int`,
    reviewAsks: countIf(sql`${A.action} = 'review_request'`),
    offline: countIf(sql`${A.offline}`),
  };
}

export async function activityTotals(f: ActivityFilter) {
  const [t] = await db.select(totalsSelect()).from(A).where(counted(f));
  return t!;
}

/** Per team member (who added or redeemed what). */
export async function activityByStaff(f: ActivityFilter) {
  return db
    .select({ userId: A.userId, name: schema.users.name, ...totalsSelect() })
    .from(A)
    .leftJoin(schema.users, eq(schema.users.id, A.userId))
    .where(counted(f))
    .groupBy(A.userId, schema.users.name)
    .orderBy(desc(sql`count(*)`));
}

/** Per location (branch performance). */
export async function activityByLocation(f: ActivityFilter) {
  return db
    .select({ locationId: A.locationId, name: schema.locations.name, ...totalsSelect() })
    .from(A)
    .leftJoin(schema.locations, eq(schema.locations.id, A.locationId))
    .where(counted(f))
    .groupBy(A.locationId, schema.locations.name)
    .orderBy(desc(sql`count(*)`));
}

export async function getReceipt(orgId: string, actionId: string) {
  const [r] = await db
    .select({ mime: schema.receiptPhotos.mime, data: schema.receiptPhotos.data, locationId: A.locationId })
    .from(schema.receiptPhotos)
    .innerJoin(A, eq(A.id, schema.receiptPhotos.actionId))
    .where(and(eq(schema.receiptPhotos.actionId, actionId), eq(schema.receiptPhotos.orgId, orgId)));
  return r ?? null;
}

/** Gift cards for the dashboard, newest first. */
export async function listGiftCards(orgId: string, opts: { customerId?: string; limit?: number } = {}) {
  return db
    .select({
      card: schema.giftCards,
      customerName: sql<string | null>`coalesce(${schema.customers.name}, ${schema.customers.phone}, ${schema.customers.email})`,
      locationName: schema.locations.name,
    })
    .from(schema.giftCards)
    .leftJoin(schema.customers, eq(schema.customers.id, schema.giftCards.customerId))
    .leftJoin(schema.locations, eq(schema.locations.id, schema.giftCards.locationId))
    .where(and(eq(schema.giftCards.orgId, orgId), opts.customerId ? eq(schema.giftCards.customerId, opts.customerId) : undefined))
    .orderBy(desc(schema.giftCards.createdAt))
    .limit(opts.limit ?? 200);
}

export async function giftCardTotals(orgId: string) {
  const [t] = await db
    .select({
      cards: sql<number>`count(*)::int`,
      soldCents: sql<number>`coalesce(sum(${schema.giftCards.initialCents}), 0)::int`,
      outstandingCents: sql<number>`coalesce(sum(${schema.giftCards.balanceCents}) filter (where ${schema.giftCards.disabledAt} is null), 0)::int`,
    })
    .from(schema.giftCards)
    .where(eq(schema.giftCards.orgId, orgId));
  const [c] = await db
    .select({
      customers: sql<number>`count(*)::int`,
      creditCents: sql<number>`coalesce(sum(${schema.customers.creditCents}), 0)::int`,
    })
    .from(schema.customers)
    .where(and(eq(schema.customers.orgId, orgId), gt(schema.customers.creditCents, 0)));
  return { ...t!, creditCustomers: c!.customers, creditCents: c!.creditCents };
}

export async function customersWithCredit(orgId: string, limit = 100) {
  return db
    .select()
    .from(schema.customers)
    .where(and(eq(schema.customers.orgId, orgId), gt(schema.customers.creditCents, 0)))
    .orderBy(desc(schema.customers.creditCents))
    .limit(limit);
}

const money = (cents: number, currency?: string) => formatMoney(cents, currency);

/** Review requests in the last 30 days: how many were sent, answered, and which staff sent them. */
export async function reviewRequestStats(orgId: string) {
  const R = schema.reviewRequests;
  const [t] = await db
    .select({ sent: sql<number>`count(*)::int`, responded: sql<number>`(count(*) filter (where ${R.respondedAt} is not null))::int` })
    .from(R)
    .where(and(eq(R.orgId, orgId), gt(R.createdAt, sql`now() - interval '30 days'`)));
  const staffAsks = await db
    .select({ name: schema.users.name, sent: sql<number>`count(*)::int` })
    .from(A)
    .leftJoin(schema.users, eq(schema.users.id, A.userId))
    .where(and(eq(A.orgId, orgId), eq(A.action, "review_request"), gt(A.createdAt, sql`now() - interval '30 days'`)))
    .groupBy(schema.users.name)
    .orderBy(desc(sql`count(*)`));
  const byStaffTotal = staffAsks.reduce((s, r) => s + r.sent, 0);
  const auto = Math.max(0, t!.sent - byStaffTotal);
  return { ...t!, byStaff: auto ? [...staffAsks, { name: null, sent: auto }] : staffAsks };
}

/** Hours since this customer's last visit check-in (null if never). Uses the database clock. */
export async function hoursSinceLastVisit(orgId: string, customerId: string) {
  const [r] = await db
    .select({ h: sql<number>`extract(epoch from now() - max(${A.createdAt})) / 3600` })
    .from(A)
    .where(and(eq(A.orgId, orgId), eq(A.customerId, customerId), eq(A.action, "visit"), eq(A.status, "done")));
  return r?.h == null ? null : Number(r.h);
}
