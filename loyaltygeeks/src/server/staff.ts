import "server-only";
import { randomInt } from "node:crypto";
import { and, desc, eq, gt, gte, inArray, ne, sql, type SQL } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import { db, schema, type Tx } from "@/db";
import { formatMoney, withBonusPct } from "@/lib/loyalty";
import { normalizeReceiptNo } from "@/lib/receipt";
import { normalizeGiftCode } from "@/lib/scan";
import { applyPoints, recordVisit } from "./customers";
import { inStoreSaleTx, redeemTx, setOrderStatusTx } from "./orders";
import { claimOfferTx, sellVipTx, spendStampsTx } from "./extras";
import { earnBonusPct } from "./features";
import { sendReviewRequest } from "./reviews";
import { deliveryConfigured } from "./messaging";

/** Who is acting, for which business and at which location. */
export type Actor = { orgId: string; userId: string | null; locationId: string; /** Business currency, for messages. */ currency?: string;
  /** Managers and owners: their points never wait for approval. */ isManager?: boolean };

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
  adjust: "Points changed by hand",
  offer_use: "Offer used",
  stamp_redeem: "Stamp card reward",
  vip_sell: "VIP membership sold",
};

/** Shown next to a sale whose points aren't on the card. */
export const STATUS_LABELS: Record<Exclude<typeof schema.staffActions.$inferSelect["status"], "done">, string> = {
  pending: "Waiting for OK",
  declined: "Declined",
  reversed: "Taken back",
};

const A = schema.staffActions;

/** Largest single amount staff can enter at the till: catches typos like 12500 for 125.00. */
export const MAX_TILL_CENTS = 5_000_00;
/** One review request per customer in this many days. */
export const REVIEW_COOLDOWN_DAYS = 30;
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
  patch: Partial<Pick<typeof schema.staffActions.$inferInsert, "points" | "amountCents" | "note" | "orderId" | "giftCardId" | "receiptNo" | "status" | "holdReason">>,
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

/** The same receipt number again within this many hours is the same receipt; tills that restart their numbers reuse one later. */
const SAME_RECEIPT_HOURS = 20;

/**
 * Why a sale has to wait for a manager, or null when the points can go on now.
 * Throws when it can't count at all: no receipt number, no photo, or a receipt already used.
 */
async function checkSale(
  tx: Tx,
  actor: Actor,
  org: typeof schema.organizations.$inferSelect,
  s: { actionId: string; customerId: string; amountCents: number; receiptNo: string | null; hasPhoto: boolean; offline: boolean },
): Promise<string | null> {
  const reasons: string[] = [];
  // Offline sales already happened and the customer has left: a manager decides instead of losing them.
  const missing = (reason: string, error: string) => {
    if (!s.offline) throw new Error(error);
    if (!actor.isManager) reasons.push(reason);
  };
  if (!s.receiptNo) missing("No receipt number", "Enter the receipt number");
  if (!s.hasPhoto && !actor.isManager) missing("No receipt photo", "Take a photo of the receipt first");

  // One sale at a time per customer, so two phones can't both be "the third sale today".
  const customer = await loadCustomer(tx, org.id, s.customerId, true);
  // Measured from when this sale happened, which for an offline one isn't now.
  const nearThis = (hours: number) =>
    sql`abs(extract(epoch from ${A.createdAt} - (select x.created_at from staff_actions x where x.id = ${s.actionId}))) < ${hours * 3600}`;
  const counts = and(eq(A.orgId, org.id), eq(A.action, "purchase"), inArray(A.status, ["done", "pending"]), ne(A.id, s.actionId));

  if (s.receiptNo) {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`${org.id}:${s.receiptNo}`}, 0))`);
    const used = await tx
      .select({
        locationId: A.locationId,
        same: sql<boolean>`${nearThis(SAME_RECEIPT_HOURS)}`,
      })
      .from(A)
      .where(and(counts, eq(A.receiptNo, s.receiptNo)));
    if (used.some((u) => u.same && u.locationId === actor.locationId)) throw new Error(`Receipt ${s.receiptNo} was already used for points`);
    if (used.length) reasons.push("Receipt number used before");
  }
  if (actor.isManager) return null;

  if (org.approvalOverCents != null && s.amountCents > org.approvalOverCents)
    reasons.push(org.approvalOverCents ? `Over ${money(org.approvalOverCents, org.currency)}` : "Every sale needs an OK");
  if (org.maxSalesPerDay > 0) {
    const [n] = await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(A)
      .where(and(counts, eq(A.customerId, customer.id), nearThis(24)));
    if (n!.n >= org.maxSalesPerDay) reasons.push(`Sale ${n!.n + 1} for this customer in 24 hours`);
  }
  if (customer.email) {
    const [own] = await tx
      .select({ id: schema.users.id })
      .from(schema.memberships)
      .innerJoin(schema.users, eq(schema.users.id, schema.memberships.userId))
      .where(and(eq(schema.memberships.orgId, org.id), sql`lower(${schema.users.email}) = lower(${customer.email})`))
      .limit(1);
    if (own) reasons.push("Team member's own card");
  }
  const [clover] = await tx
    .select({ id: schema.cloverConnections.id })
    .from(schema.cloverConnections)
    .where(eq(schema.cloverConnections.locationId, actor.locationId))
    .limit(1);
  if (clover) reasons.push("Clover adds points here by itself");
  return reasons.length ? reasons.join(" · ") : null;
}

/**
 * Points for a purchase amount, with a receipt number and photo (see checkSale). When the sale
 * has to wait for a manager, no points are given yet and `held` says why.
 */
export async function staffPurchase(
  actor: Actor,
  input: {
    customerId: string;
    amountCents: number | null;
    receipt?: string | null;
    receiptNo?: string | null;
    /** Typed in on the dashboard, where there's no camera. Managers only. */
    atDesk?: boolean;
  } & SyncMeta,
): Promise<{ points: number; amountCents: number; held?: string } | { duplicate: true }> {
  const amountCents = checkAmount(input.amountCents, "sale amount");
  const receipt = parseReceipt(input.receipt);
  return run(async (tx) => {
    const org = await loadOrg(tx, actor.orgId);
    const id = await begin(tx, actor, "purchase", { customerId: input.customerId, meta: input });
    const receiptNo = normalizeReceiptNo(input.receiptNo);
    if (org.requireReceiptPhoto && !receipt && !(input.atDesk && actor.isManager) && !(org.requireSaleProof && input.offline))
      throw new Error("Take a photo of the receipt first");
    if (org.requireSaleProof) {
      const held = await checkSale(tx, actor, org, { actionId: id, customerId: input.customerId, amountCents, receiptNo, hasPhoto: !!receipt, offline: !!input.offline });
      if (held) {
        await finish(tx, id, { amountCents, receiptNo, status: "pending", holdReason: held }, receipt, actor.orgId);
        return { points: 0, amountCents, held };
      }
    }
    const r = await inStoreSaleTx(tx, { orgId: actor.orgId, locationId: actor.locationId, amountCents, customer: { id: input.customerId }, at: happenedAt(input.at) });
    await finish(tx, id, { points: r.points, amountCents, orderId: r.order.id, receiptNo }, receipt, actor.orgId);
    return { points: r.points, amountCents };
  });
}

/** One-tap visit check-in: fixed points per visit (punch-card style), once per cooldown window. */
export async function staffVisit(actor: Actor, input: { customerId: string; receipt?: string | null } & SyncMeta) {
  const receipt = parseReceipt(input.receipt);
  return run(async (tx) => {
    const org = await loadOrg(tx, actor.orgId);
    if (org.visitPoints <= 0) throw new Error("Visit check-ins are turned off for this business");
    if (org.requireSaleProof && !actor.isManager) throw new Error("Only managers can give check-in points. Add the purchase with its receipt instead");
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

// ---------- Manager decisions ----------

/** Who is deciding. locationScope null = every location. */
export type Decider = { orgId: string; userId: string; locationScope: string | null };

async function lockAction(tx: Tx, by: Decider, actionId: string) {
  const [a] = await tx.select().from(A).where(and(eq(A.id, actionId), eq(A.orgId, by.orgId))).for("update");
  if (!a) throw new Error("That entry isn't there any more");
  if (by.locationScope && a.locationId !== by.locationScope) throw new Error("You don't have access to this location");
  return a;
}

const decided = (by: Decider) => ({ decidedBy: by.userId, decidedAt: sql`now()` });

/** OK a waiting sale: the points go on the card now. Returns the points given. */
export async function approveSale(by: Decider, actionId: string) {
  return db.transaction(async (tx) => {
    const a = await lockAction(tx, by, actionId);
    if (a.status !== "pending") throw new Error("Someone already decided this one");
    if (!a.customerId || !a.locationId) throw new Error("The customer or location was deleted, so there's nowhere to put the points");
    const r = await inStoreSaleTx(tx, { orgId: a.orgId, locationId: a.locationId, amountCents: a.amountCents, customer: { id: a.customerId }, at: a.createdAt });
    await tx.update(A).set({ status: "done", points: r.points, orderId: r.order.id, ...decided(by) }).where(eq(A.id, a.id));
    return r.points;
  });
}

/** Turn down a waiting sale: no points were given, none will be. */
export async function declineSale(by: Decider, actionId: string) {
  await db.transaction(async (tx) => {
    const a = await lockAction(tx, by, actionId);
    if (a.status !== "pending") throw new Error("Someone already decided this one");
    await tx.update(A).set({ status: "declined", ...decided(by) }).where(eq(A.id, a.id));
  });
}

/**
 * Undo a purchase or check-in that shouldn't have counted. Returns the points taken back, which
 * is less than were given when the customer already spent some: a balance never goes below 0.
 */
export async function takeBackPoints(by: Decider, actionId: string) {
  return db.transaction(async (tx) => {
    const a = await lockAction(tx, by, actionId);
    if (a.status !== "done" || (a.action !== "purchase" && a.action !== "visit")) throw new Error("These points can't be taken back");
    let taken = 0;
    if (a.customerId) {
      const before = await loadCustomer(tx, a.orgId, a.customerId, true);
      taken = Math.min(a.points, Math.max(0, before.pointsBalance));
      if (a.orderId) {
        const [o] = await tx.select({ status: schema.orders.status }).from(schema.orders).where(eq(schema.orders.id, a.orderId));
        if (o?.status === "cancelled") taken = 0; // already undone on the Orders page
        else if (o) await setOrderStatusTx(tx, a.orgId, a.orderId, "cancelled");
      } else {
        await applyPoints(tx, { orgId: a.orgId, customerId: a.customerId, points: -taken, type: "adjust", locationId: a.locationId, note: "Check-in taken back" });
      }
      const C = schema.customers;
      await tx
        .update(C)
        .set({
          lifetimePoints: sql`greatest(0, ${C.lifetimePoints} - ${a.points})`,
          totalSpentCents: sql`greatest(0, ${C.totalSpentCents} - ${a.amountCents})`,
          visitCount: sql`greatest(0, ${C.visitCount} - 1)`,
        })
        .where(eq(C.id, a.customerId));
    }
    await tx.update(A).set({ status: "reversed", ...decided(by) }).where(eq(A.id, a.id));
    return taken;
  });
}

/** A manager adds or removes points by hand. Always with a reason, and always in the shift log. */
export async function adjustPointsByHand(by: Decider, input: { customerId: string; points: number | null; note: string | null }) {
  const { points } = input;
  const note = input.note?.trim().slice(0, 140);
  if (!points) throw new Error("Enter a points amount (use a minus sign to remove)");
  if (!note) throw new Error("Write a reason, so there's a record of why");
  await db.transaction(async (tx) => {
    await applyPoints(tx, { orgId: by.orgId, customerId: input.customerId, points, type: "adjust", locationId: by.locationScope, note });
    await tx.insert(A).values({ orgId: by.orgId, locationId: by.locationScope, userId: by.userId, customerId: input.customerId, action: "adjust", points, note });
  });
}

/** Sales waiting for a manager, oldest first. */
export async function pendingSales(orgId: string, locationId?: string | null) {
  return db
    .select({
      id: A.id,
      amountCents: A.amountCents,
      receiptNo: A.receiptNo,
      holdReason: A.holdReason,
      hasReceipt: A.hasReceipt,
      offline: A.offline,
      createdAt: A.createdAt,
      customerId: A.customerId,
      customerName: sql<string | null>`coalesce(${schema.customers.name}, ${schema.customers.phone}, ${schema.customers.email})`,
      staffName: schema.users.name,
      locationName: schema.locations.name,
    })
    .from(A)
    .leftJoin(schema.customers, eq(schema.customers.id, A.customerId))
    .leftJoin(schema.users, eq(schema.users.id, A.userId))
    .leftJoin(schema.locations, eq(schema.locations.id, A.locationId))
    .where(and(eq(A.orgId, orgId), eq(A.status, "pending"), locationId ? eq(A.locationId, locationId) : undefined))
    .orderBy(A.createdAt)
    .limit(100);
}

export async function pendingCount(orgId: string, locationId?: string | null) {
  return db.$count(A, and(eq(A.orgId, orgId), eq(A.status, "pending"), locationId ? eq(A.locationId, locationId) : undefined));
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
  return { ok: true as const, channel: c.phone ? ("text" as const) : ("email" as const) };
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

/** Totals leave out sales that are waiting, turned down or taken back. */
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
      receiptNo: schema.staffActions.receiptNo,
      status: schema.staffActions.status,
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
    pointsRedeemed: sql<number>`coalesce(-sum(${A.points}) filter (where ${A.points} < 0 and ${A.action} = 'redeem'), 0)::int`,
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
