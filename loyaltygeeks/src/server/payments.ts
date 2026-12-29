import "server-only";
import Stripe from "stripe";
import { and, eq, isNull, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { appUrl } from "./messaging";
import { stripe, stripeEnabled, verifyStripeWebhook } from "./stripe";
import { newOnlineOrder } from "./new-online-order";
import { markOrderPaid, setOrderStatus } from "./orders";

/**
 * Payments use Stripe Connect with direct charges: each location connects its
 * own Stripe account (stores can have different owners), is the merchant of record and gets paid out directly.
 * LoyaltyGeeks can take an optional platform fee (PLATFORM_FEE_BPS, 100 = 1%).
 */

export { stripeEnabled };

type Loc = typeof schema.locations.$inferSelect;

export function canTakeCardPayments(loc: Pick<Loc, "stripeAccountId" | "stripeCardPaymentsActive">) {
  return stripeEnabled() && !!loc.stripeAccountId && loc.stripeCardPaymentsActive;
}

/** Create the location's connected account (first time) and return a Stripe onboarding link. */
export async function startStripeOnboarding(orgName: string, loc: Loc, contactEmail: string) {
  let accountId = loc.stripeAccountId;
  if (!accountId) {
    const account = await stripe().v2.core.accounts.create({
      display_name: `${orgName} ${loc.name}`,
      contact_email: contactEmail,
      dashboard: "full",
      defaults: { responsibilities: { fees_collector: "stripe", losses_collector: "stripe" } },
      configuration: { merchant: { capabilities: { card_payments: { requested: true } } } },
    });
    accountId = account.id;
    const [saved] = await db
      .update(schema.locations)
      .set({ stripeAccountId: accountId })
      .where(and(eq(schema.locations.id, loc.id), isNull(schema.locations.stripeAccountId)))
      .returning();
    if (!saved) throw new Error("This location was just connected. Refresh the page and continue there");
  }
  const link = await stripe().v2.core.accountLinks.create({
    account: accountId,
    use_case: {
      type: "account_onboarding",
      account_onboarding: {
        refresh_url: appUrl("/dashboard/payments?stripe=refresh"),
        return_url: appUrl("/dashboard/payments?stripe=return"),
      },
    },
  });
  return link.url;
}

/** Re-check whether the connected account can take card payments and cache it. */
export async function refreshStripeStatus(loc: Loc) {
  if (!loc.stripeAccountId || !stripeEnabled()) return false;
  const account = await stripe().v2.core.accounts.retrieve(loc.stripeAccountId, { include: ["configuration.merchant"] });
  const active = account.configuration?.merchant?.capabilities?.card_payments?.status === "active";
  if (active !== loc.stripeCardPaymentsActive) {
    await db.update(schema.locations).set({ stripeCardPaymentsActive: active }).where(eq(schema.locations.id, loc.id));
  }
  return active;
}

export function platformFee(totalCents: number) {
  const bps = Number(process.env.PLATFORM_FEE_BPS ?? "0");
  if (!Number.isFinite(bps) || bps <= 0) return 0;
  return Math.floor((totalCents * bps) / 10000);
}

/** Our fee is on the food only, never on the driver's fee or tip. */
const orderPlatformFee = (o: typeof schema.orders.$inferSelect) => platformFee(o.totalCents - o.deliveryFeeCents - o.tipCents);

/** Start Stripe Checkout for an order that's waiting for payment. Returns the URL to send the customer to. */
export async function createOrderCheckout(orderId: string) {
  const [row] = await db
    .select({ order: schema.orders, org: schema.organizations, loc: schema.locations })
    .from(schema.orders)
    .innerJoin(schema.organizations, eq(schema.organizations.id, schema.orders.orgId))
    .innerJoin(schema.locations, eq(schema.locations.id, schema.orders.locationId))
    .where(eq(schema.orders.id, orderId));
  if (!row) throw new Error("Order not found");
  const { order, org, loc } = row;
  if (order.paymentStatus !== "pending") throw new Error("This order doesn't need payment");
  if (!canTakeCardPayments(loc)) throw new Error("This store can't take online payments right now");
  const items = await db.select().from(schema.orderItems).where(eq(schema.orderItems.orderId, order.id));

  // One line for the whole order so the charge always equals our total
  // (rewards and tax are already applied).
  const fee = orderPlatformFee(order);
  const back = appUrl(`/s/${org.slug}/order/${order.id}`);
  const session = await stripe().checkout.sessions.create(
    {
      mode: "payment",
      line_items: [
        {
          quantity: 1,
          price_data: {
            currency: org.currency,
            unit_amount: order.totalCents,
            product_data: {
              name: `Order #${order.number} · ${org.name} (${loc.name})`,
              description: [...items.map((i) => `${i.quantity} × ${i.name}`), ...(order.fulfillment === "delivery" ? ["delivery"] : [])].join(", ").slice(0, 500) || undefined,
            },
          },
        },
      ],
      success_url: `${back}?paid=1`,
      cancel_url: `${back}?payment=cancelled`,
      client_reference_id: order.id,
      metadata: { orderId: order.id },
      payment_intent_data: { metadata: { orderId: order.id }, ...(fee > 0 && { application_fee_amount: fee }) },
      expires_at: Math.floor(Date.now() / 1000) + 30 * 60, // unpaid orders are released after 30 minutes
    },
    { stripeAccount: loc.stripeAccountId!, idempotencyKey: `checkout-${order.id}-${order.stripeCheckoutSessionId ?? "first"}` },
  );
  await db.update(schema.orders).set({ stripeCheckoutSessionId: session.id, stripeAccountId: loc.stripeAccountId }).where(eq(schema.orders.id, order.id));
  if (!session.url) throw new Error("Stripe didn't return a checkout link");
  return session.url;
}

/** The Stripe account an order's payment is with. */
const paidTo = sql<string | null>`coalesce(${schema.orders.stripeAccountId}, ${schema.organizations.stripeAccountId})`;

/** Refund a paid card order (used when staff cancel it). */
export async function refundOrder(orderId: string) {
  const [row] = await db
    .select({ order: schema.orders, account: paidTo })
    .from(schema.orders)
    .innerJoin(schema.organizations, eq(schema.organizations.id, schema.orders.orgId))
    .where(eq(schema.orders.id, orderId));
  if (!row || row.order.paymentStatus !== "paid" || !row.order.stripePaymentIntentId || !row.account) return false;
  await stripe().refunds.create(
    { payment_intent: row.order.stripePaymentIntentId, ...(orderPlatformFee(row.order) > 0 && { refund_application_fee: true }) },
    { stripeAccount: row.account, idempotencyKey: `refund-${orderId}` },
  );
  await db.update(schema.orders).set({ paymentStatus: "refunded" }).where(eq(schema.orders.id, orderId));
  return true;
}

/** Verify and parse a webhook from Stripe (Connect endpoint: events from connected accounts). */
export function parseWebhook(rawBody: string, signature: string) {
  return verifyStripeWebhook(rawBody, signature, process.env.STRIPE_WEBHOOK_SECRET);
}

/** Any connected store can put any order number on its own Stripe events, so only believe the store the order belongs to. */
async function fromOrdersStore(event: Stripe.Event, orderId: string) {
  const [row] = await db
    .select({ account: paidTo })
    .from(schema.orders)
    .innerJoin(schema.organizations, eq(schema.organizations.id, schema.orders.orgId))
    .where(eq(schema.orders.id, orderId));
  if (row?.account && row.account === event.account) return true;
  console.warn(`[stripe] ignored ${event.type} for order ${orderId}: it came from another account`);
  return false;
}

export async function handleStripeEvent(event: Stripe.Event) {
  switch (event.type) {
    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded": {
      const s = event.data.object;
      const orderId = s.metadata?.orderId;
      if (!orderId || s.payment_status !== "paid" || !(await fromOrdersStore(event, orderId))) return;
      const pi = typeof s.payment_intent === "string" ? s.payment_intent : (s.payment_intent?.id ?? null);
      if (await markOrderPaid(orderId, pi)) newOnlineOrder(orderId);
      return;
    }
    case "checkout.session.expired":
    case "checkout.session.async_payment_failed": {
      const orderId = event.data.object.metadata?.orderId;
      if (!orderId || !(await fromOrdersStore(event, orderId))) return;
      const [o] = await db
        .select()
        .from(schema.orders)
        .where(and(eq(schema.orders.id, orderId), eq(schema.orders.paymentStatus, "pending")));
      // Only release the order if this is still its live checkout session.
      if (o && o.stripeCheckoutSessionId === event.data.object.id) await setOrderStatus(o.orgId, o.id, "cancelled");
      return;
    }
  }
}
