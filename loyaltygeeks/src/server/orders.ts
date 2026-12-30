import "server-only";
import { and, eq, inArray, sql } from "drizzle-orm";
import { db, schema, type Tx } from "@/db";
import type { DropoffAddress } from "@/lib/delivery";
import { isOpen } from "@/lib/hours";
import { priceChoices, type Choice } from "@/lib/menu-options";
import { formatMoney, moneyOffLabel, normalizePhone, priceOrder, pointsForSpend, withBonusPct } from "@/lib/loyalty";
import { applyPoints, recordVisit, upsertCustomer, type ContactInput } from "./customers";
import { afterPurchase, undoPurchaseBonuses } from "./extras";
import { earnBonusPct } from "./features";
import { orgHasAccess } from "./platform";
import { scheduleWalletSync } from "./wallet";

export type PlaceOrderInput = {
  orgId: string;
  locationId: string;
  channel: "online" | "in_store";
  items: { menuItemId: string; quantity: number; choices?: Choice[] }[];
  customer: ContactInput;
  redeemReward?: boolean;
  /** A money-off reward from the rewards menu to use instead of the standard one. */
  rewardId?: string | null;
  notes?: string | null;
  /** "card" = pay online with Stripe. Points are earned once payment succeeds. */
  paymentMethod?: "pay_at_pickup" | "card";
  /** Bring it to the customer. The fee must already be checked against the courier's price. */
  delivery?: { address: DropoffAddress; feeCents: number; tipCents: number } | null;
};

/**
 * Create a pickup or delivery order: links or creates the CRM contact, applies a reward if
 * asked, earns points on what was paid, and logs every points change.
 */
export async function placeOrder(input: PlaceOrderInput) {
  if (!input.items.length) throw new Error("Your cart is empty");
  return db.transaction(async (tx) => {
    const [org] = await tx.select().from(schema.organizations).where(eq(schema.organizations.id, input.orgId));
    const [loc] = await tx
      .select()
      .from(schema.locations)
      .where(and(eq(schema.locations.id, input.locationId), eq(schema.locations.orgId, input.orgId)));
    if (!org || !loc) throw new Error("Store not found");
    if (input.channel === "online" && !loc.acceptingOrders) throw new Error("This location isn't taking online orders right now");
    if (input.channel === "online" && !(await orgHasAccess(org.id))) throw new Error("This store isn't taking online orders right now");

    if (input.channel === "online" && !isOpen(loc.hours, loc.timeZone)) throw new Error("This location is closed right now. Please order during opening hours");

    const ids = [...new Set(input.items.map((i) => i.menuItemId))];
    const menu = await tx
      .select()
      .from(schema.menuItems)
      .where(and(eq(schema.menuItems.orgId, org.id), inArray(schema.menuItems.id, ids), eq(schema.menuItems.active, true)));
    const byId = new Map(menu.map((m) => [m.id, m]));
    const lines = input.items.map((i) => {
      const m = byId.get(i.menuItemId);
      if (!m) throw new Error("An item in your cart is no longer available");
      const { extraCents, label } = priceChoices(m.options, i.choices ?? []);
      return { item: m, choices: label, unitPriceCents: m.priceCents + extraCents, quantity: i.quantity };
    });

    const { delivery } = input;
    const contactName = input.customer.name?.trim();
    const contactPhone = normalizePhone(input.customer.phone);
    if (delivery) {
      if (!loc.delivery?.enabled) throw new Error("This location doesn't deliver right now");
      if (input.paymentMethod !== "card") throw new Error("Delivery orders are paid online");
      if (!contactName || !contactPhone) throw new Error("The driver needs your name and phone number");
      const food = lines.reduce((sum, l) => sum + l.unitPriceCents * l.quantity, 0);
      if (food < loc.delivery.minOrderCents) throw new Error(`Delivery orders start at ${formatMoney(loc.delivery.minOrderCents, org.currency)}`);
    }

    const customer = await upsertCustomer(tx, org.id, { ...input.customer, homeLocationId: loc.id });
    const payByCard = input.paymentMethod === "card";
    let reward: { cost: number; valueCents: number } | undefined;
    if (input.redeemReward && input.rewardId) {
      const r = await findReward(tx, org.id, input.rewardId);
      if (r.valueCents == null) throw new Error("That reward can only be used at the counter");
      reward = { cost: r.pointsCost, valueCents: r.valueCents };
    }
    const totals = priceOrder(lines, org, {
      redeemReward: input.redeemReward,
      reward,
      pointsBalance: customer.pointsBalance,
      deliveryFeeCents: delivery?.feeCents,
      tipCents: delivery?.tipCents,
    });
    // Tiers, VIP membership and double points days add to it, as they stand at the time of the order.
    totals.pointsEarned = withBonusPct(totals.pointsEarned, await earnBonusPct(tx, org, customer));

    const [order] = await tx
      .insert(schema.orders)
      .values({
        orgId: org.id,
        locationId: loc.id,
        customerId: customer.id,
        channel: input.channel,
        paymentMethod: payByCard ? "card" : "pay_at_pickup",
        // A fully-covered order (reward >= total) has nothing to charge.
        paymentStatus: payByCard ? (totals.totalCents > 0 ? "pending" : "paid") : "unpaid",
        pickupName: input.customer.name ?? customer.name,
        notes: input.notes ?? null,
        fulfillment: delivery ? "delivery" : "pickup",
        ...totals,
      })
      .returning();

    await tx.insert(schema.orderItems).values(
      lines.map((l) => ({
        orderId: order.id,
        menuItemId: l.item.id,
        name: l.item.name,
        choices: l.choices,
        unitPriceCents: l.unitPriceCents,
        quantity: l.quantity,
      })),
    );

    if (delivery) {
      await tx.insert(schema.deliveries).values({
        orderId: order.id,
        orgId: org.id,
        address: delivery.address,
        contactName: contactName!,
        contactPhone: contactPhone!,
      });
    }

    if (totals.pointsRedeemed) {
      await applyPoints(tx, {
        orgId: org.id,
        customerId: customer.id,
        points: -totals.pointsRedeemed,
        type: "redeem",
        locationId: loc.id,
        orderId: order.id,
        note: "Reward applied to order",
        valueCents: -totals.discountCents,
      });
    }
    // Rewards are used up right away so they can't be spent twice. Earned
    // points wait for payment on card orders.
    if (order.paymentStatus !== "pending") {
      await awardOrderPoints(tx, order);
      await afterPurchase(tx, order.id);
    }
    return order;
  });
}

type Order = typeof schema.orders.$inferSelect;

/** Did this order's earned points already land on the customer? */
export function pointsAwarded(o: Pick<Order, "paymentMethod" | "paymentStatus">) {
  return o.paymentMethod === "pay_at_pickup" || o.paymentStatus === "paid" || o.paymentStatus === "refunded";
}

async function awardOrderPoints(tx: Tx, order: Order) {
  if (!order.customerId) return;
  await applyPoints(tx, {
    orgId: order.orgId,
    customerId: order.customerId,
    points: order.pointsEarned,
    type: "earn",
    locationId: order.locationId,
    orderId: order.id,
  });
  // What the driver gets isn't money spent at the business.
  await recordVisit(tx, order.customerId, order.totalCents - order.deliveryFeeCents - order.tipCents);
}

/** Stripe confirmed payment: mark paid and give the customer their points (once). */
export async function markOrderPaid(orderId: string, paymentIntentId: string | null) {
  return db.transaction(async (tx) => {
    const [o] = await tx
      .update(schema.orders)
      .set({ paymentStatus: "paid", stripePaymentIntentId: paymentIntentId })
      .where(and(eq(schema.orders.id, orderId), eq(schema.orders.paymentStatus, "pending")))
      .returning();
    if (o) {
      await awardOrderPoints(tx, o);
      await afterPurchase(tx, o.id);
    }
    return o ?? null;
  });
}

export type InStoreSaleInput = {
  orgId: string;
  locationId: string;
  amountCents: number;
  /** Contact details (found or created), or { id } for a customer already on file, e.g. after a card scan. */
  customer: ContactInput | { id: string };
  /** When it happened, for scans saved offline (decides double points hours). Default now. */
  at?: Date;
};

/** Staff rings up a sale on their own POS and awards points by phone or email. */
export async function recordInStoreSale(input: InStoreSaleInput) {
  return db.transaction((tx) => inStoreSaleTx(tx, input));
}

/** recordInStoreSale inside a transaction the caller already opened. */
export async function inStoreSaleTx(tx: Tx, input: InStoreSaleInput) {
  if (!Number.isInteger(input.amountCents) || input.amountCents <= 0) throw new Error("Enter the sale amount");
  const [org] = await tx.select().from(schema.organizations).where(eq(schema.organizations.id, input.orgId));
  if (!org) throw new Error("Business not found");
  const customer = await findOrUpsert(tx, org.id, input.customer, input.locationId);
  const points = withBonusPct(pointsForSpend(input.amountCents, org.pointsPerDollar), await earnBonusPct(tx, org, customer, input.at));
  const [order] = await tx
    .insert(schema.orders)
    .values({
      orgId: org.id,
      locationId: input.locationId,
      customerId: customer.id,
      channel: "in_store",
      status: "completed",
      subtotalCents: input.amountCents,
      totalCents: input.amountCents,
      pointsEarned: points,
      pickupName: customer.name,
    })
    .returning();
  await applyPoints(tx, {
    orgId: org.id,
    customerId: customer.id,
    points,
    type: "earn",
    locationId: input.locationId,
    orderId: order.id,
    note: "In-store purchase",
  });
  await recordVisit(tx, customer.id, input.amountCents);
  await afterPurchase(tx, order.id);
  return { order, customer, points };
}

export type RedeemInput = { orgId: string; locationId: string; customerId: string; rewardId?: string | null };

/**
 * Redeem a reward at the counter without an online order: one from the rewards menu
 * (rewardId) or, without one, the standard money-off reward.
 */
export async function redeemRewardInStore(input: RedeemInput) {
  return db.transaction((tx) => redeemTx(tx, input));
}

async function findReward(tx: Tx, orgId: string, rewardId: string) {
  const [r] = await tx
    .select()
    .from(schema.rewards)
    .where(and(eq(schema.rewards.id, rewardId), eq(schema.rewards.orgId, orgId), eq(schema.rewards.active, true)));
  if (!r) throw new Error("That reward isn't available");
  return r;
}

/** redeemRewardInStore inside a transaction the caller already opened. Returns the points spent and what for. */
export async function redeemTx(tx: Tx, input: RedeemInput) {
  const [org] = await tx.select().from(schema.organizations).where(eq(schema.organizations.id, input.orgId));
  if (!org) throw new Error("Business not found");
  let cost = org.rewardThreshold;
  let note = "Reward redeemed in store";
  let valueCents: number | null = org.rewardValueCents;
  if (input.rewardId) {
    const r = await findReward(tx, org.id, input.rewardId);
    cost = r.pointsCost;
    valueCents = r.valueCents; // null for a free item: counted at the points rate
    note = `Redeemed: ${r.valueCents == null ? r.name : moneyOffLabel(r.valueCents, org.currency)}`;
  }
  await applyPoints(tx, {
    orgId: org.id,
    customerId: input.customerId,
    points: -cost,
    type: "redeem",
    locationId: input.locationId,
    note,
    valueCents: valueCents == null ? null : -valueCents,
  });
  return { cost, note };
}

export const ORDER_FLOW = ["received", "preparing", "ready", "completed"] as const;
export type OrderStatus = (typeof ORDER_FLOW)[number] | "cancelled";

export async function setOrderStatus(orgId: string, orderId: string, status: OrderStatus) {
  return db.transaction((tx) => setOrderStatusTx(tx, orgId, orderId, status));
}

/** setOrderStatus inside a transaction the caller already opened. */
export async function setOrderStatusTx(tx: Tx, orgId: string, orderId: string, status: OrderStatus) {
  const [before] = await tx
    .select()
    .from(schema.orders)
    .where(and(eq(schema.orders.id, orderId), eq(schema.orders.orgId, orgId)))
    .for("update");
  if (!before) throw new Error("Order not found");
  if (before.status === "cancelled") throw new Error("This order was already cancelled");

  const [o] = await tx
    .update(schema.orders)
    .set({
      status,
      // An unpaid online-card order that's cancelled will never be paid.
      ...(status === "cancelled" && before.paymentStatus === "pending" && { paymentStatus: "failed" as const }),
    })
    .where(eq(schema.orders.id, orderId))
    .returning();

  // Pay-at-pickup orders count for challenges, referrals and stamps once they're handed over.
  if (status === "completed") await afterPurchase(tx, orderId);
  if (status === "cancelled") await undoPurchaseBonuses(tx, orderId);

  // Cancelling gives back any reward used and takes back points earned.
  if (status === "cancelled" && before.customerId) {
    const net = before.pointsRedeemed - (pointsAwarded(before) ? before.pointsEarned : 0);
    if (net !== 0) {
      await tx
        .update(schema.customers)
        .set({ pointsBalance: sql`greatest(0, ${schema.customers.pointsBalance} + ${net})`, walletUpdatedAt: sql`now()` })
        .where(eq(schema.customers.id, before.customerId));
      scheduleWalletSync(before.customerId);
      // Undo exactly what the order's points were worth. Null (worked out later) if any row predates values.
      const P = schema.pointsTransactions;
      const [v] = await tx
        .select({ cents: sql<number | null>`case when bool_and(${P.valueCents} is not null) then -sum(${P.valueCents}) end` })
        .from(P)
        .where(eq(P.orderId, orderId));
      await tx.insert(P).values({
        orgId,
        customerId: before.customerId,
        locationId: before.locationId,
        orderId,
        type: "adjust",
        points: net,
        valueCents: v?.cents ?? null,
        note: `Order #${before.number} cancelled`,
      });
    }
  }
  return o;
}

async function findOrUpsert(tx: Tx, orgId: string, c: ContactInput | { id: string }, locationId: string) {
  if ("id" in c) {
    const [row] = await tx
      .select()
      .from(schema.customers)
      .where(and(eq(schema.customers.id, c.id), eq(schema.customers.orgId, orgId)));
    if (!row) throw new Error("Customer not found");
    return row;
  }
  return upsertCustomer(tx, orgId, { ...c, homeLocationId: locationId });
}
