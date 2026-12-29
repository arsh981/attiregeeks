import "server-only";
import type Stripe from "stripe";
import { eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { PLANS, PLAN_CURRENCY, isPlanId, planFromLookupKey, planLookupKey, statusGivesAccess, type PlanId } from "@/lib/plans";
import { alertPaymentFailed, alertSubscriptionEnded } from "./billing-alerts";
import { appUrl } from "./messaging";
import { stripe, stripeEnabled, verifyStripeWebhook } from "./stripe";

/**
 * LoyaltyGeeks plan billing: each business subscribes to a plan on the platform's
 * own Stripe account (STRIPE_SECRET_KEY, the AttireGeeks account). Quantity = number
 * of locations. Access follows the subscription status via the billing webhook.
 */

const org = schema.organizations;
type Org = typeof org.$inferSelect;

export const billingEnabled = stripeEnabled;

/** Find the monthly price for a plan by lookup key, creating the product + price the first time. */
async function ensurePrice(plan: PlanId) {
  const key = planLookupKey(plan);
  const found = await stripe().prices.list({ lookup_keys: [key], active: true, limit: 1 });
  if (found.data[0]) return found.data[0].id;
  const p = PLANS[plan];
  const price = await stripe().prices.create({
    currency: PLAN_CURRENCY,
    unit_amount: p.priceCents,
    recurring: { interval: "month" },
    lookup_key: key,
    product_data: { name: `LoyaltyGeeks ${p.name} (per location)` },
    metadata: { app: "loyaltygeeks", plan },
  });
  return price.id;
}

export async function locationCount(orgId: string) {
  const [r] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(schema.locations)
    .where(eq(schema.locations.orgId, orgId));
  return Math.max(1, r?.n ?? 1);
}

async function ensureCustomer(o: Org, email: string) {
  if (o.stripeCustomerId) return o.stripeCustomerId;
  const c = await stripe().customers.create({
    name: o.name,
    email,
    metadata: { app: "loyaltygeeks", orgId: o.id },
  });
  await db.update(org).set({ stripeCustomerId: c.id }).where(eq(org.id, o.id));
  return c.id;
}

/**
 * Subscribe to (or switch to) a plan. Returns a URL to send the owner to:
 * Stripe Checkout for a new subscription, or back to the billing page after a plan change.
 */
export async function choosePlan(o: Org, plan: PlanId, email: string): Promise<string> {
  const price = await ensurePrice(plan);
  const quantity = await locationCount(o.id);

  if (o.stripeSubscriptionId && statusGivesAccess(o.subscriptionStatus)) {
    const sub = await stripe().subscriptions.retrieve(o.stripeSubscriptionId);
    const item = sub.items.data[0];
    const updated = await stripe().subscriptions.update(sub.id, {
      items: [{ id: item.id, price, quantity }],
      proration_behavior: "create_prorations",
      metadata: { ...sub.metadata, orgId: o.id, plan },
    });
    await applySubscription(updated);
    return `/dashboard/billing?msg=${encodeURIComponent(`You're now on ${PLANS[plan].name}.`)}`;
  }

  const customer = await ensureCustomer(o, email);
  const session = await stripe().checkout.sessions.create({
    mode: "subscription",
    customer,
    client_reference_id: o.id,
    line_items: [{ price, quantity }],
    allow_promotion_codes: true,
    subscription_data: { metadata: { app: "loyaltygeeks", orgId: o.id, plan } },
    metadata: { app: "loyaltygeeks", orgId: o.id, plan },
    success_url: appUrl(`/dashboard/billing?msg=${encodeURIComponent("Thanks! Your plan is active.")}`),
    cancel_url: appUrl("/dashboard/billing"),
  });
  if (!session.url) throw new Error("Stripe didn't return a checkout link");
  return session.url;
}

/** Stripe's hosted page for updating the card, viewing invoices or cancelling. */
export async function billingPortalUrl(o: Org) {
  if (!o.stripeCustomerId) throw new Error("No billing account yet. Choose a plan first.");
  const s = await stripe().billingPortal.sessions.create({
    customer: o.stripeCustomerId,
    return_url: appUrl("/dashboard/billing"),
  });
  return s.url;
}

/** Keep the subscription quantity equal to the number of locations (call after adding/removing one). */
export async function syncSubscriptionQuantity(orgId: string) {
  if (!billingEnabled()) return;
  const [o] = await db.select().from(org).where(eq(org.id, orgId));
  if (!o?.stripeSubscriptionId || !statusGivesAccess(o.subscriptionStatus)) return;
  try {
    const quantity = await locationCount(orgId);
    const sub = await stripe().subscriptions.retrieve(o.stripeSubscriptionId);
    const item = sub.items.data[0];
    if (item && item.quantity !== quantity) {
      await stripe().subscriptions.update(sub.id, {
        items: [{ id: item.id, quantity }],
        proration_behavior: "create_prorations",
      });
    }
  } catch (e) {
    console.error("billing: couldn't sync location count", e);
  }
}

export type SubscriptionLike = {
  id: string;
  status: string;
  customer: string | { id: string };
  metadata?: Record<string, string> | null;
  items: { data: { current_period_end?: number | null; price?: { lookup_key?: string | null } | null }[] };
};

/** Save a subscription's state on its business and turn access on or off to match. */
export async function applySubscription(sub: SubscriptionLike) {
  const customerId = typeof sub.customer === "string" ? sub.customer : sub.customer.id;
  const orgId = sub.metadata?.orgId;
  const where = orgId ? eq(org.id, orgId) : eq(org.stripeCustomerId, customerId);

  const item = sub.items.data[0];
  const plan = isPlanId(sub.metadata?.plan) ? sub.metadata.plan : planFromLookupKey(item?.price?.lookup_key);
  const periodEnd = item?.current_period_end ? new Date(item.current_period_end * 1000) : null;
  const access = statusGivesAccess(sub.status);
  // Businesses on Clover are free: a cancelled Stripe plan mustn't take their access away.
  const [current] = await db.select({ free: org.freeViaClover }).from(org).where(where);
  const keepAccess = current?.free === true;

  await db
    .update(org)
    .set({
      stripeCustomerId: customerId,
      stripeSubscriptionId: sub.id,
      subscriptionStatus: sub.status,
      currentPeriodEnd: periodEnd,
      ...(plan ? { billingPlan: plan } : {}),
      // Paid = full access. Ended = access stops now (admin can still extend a trial).
      ...(access || keepAccess ? { plan: "active" as const } : { plan: "trial" as const, trialEndsAt: sql`now()` }),
    })
    .where(where);
}

export function parseBillingWebhook(rawBody: string, signature: string) {
  return verifyStripeWebhook(rawBody, signature, process.env.STRIPE_BILLING_WEBHOOK_SECRET);
}

export async function handleBillingEvent(event: Stripe.Event) {
  switch (event.type) {
    case "checkout.session.completed": {
      const s = event.data.object;
      if (s.mode !== "subscription" || s.metadata?.app !== "loyaltygeeks" || !s.subscription) return;
      const subId = typeof s.subscription === "string" ? s.subscription : s.subscription.id;
      await applySubscription(await stripe().subscriptions.retrieve(subId));
      return;
    }
    case "customer.subscription.created":
    case "customer.subscription.updated":
    case "customer.subscription.deleted": {
      const sub = event.data.object;
      // The same Stripe account also bills SignageGeeks; only change access for our own
      // subscriptions. The owner gets an email about either product's.
      if (sub.metadata?.app === "loyaltygeeks") await applySubscription(sub);
      await alertSubscriptionEnded(sub);
      return;
    }
    case "invoice.payment_failed":
      await alertPaymentFailed(event.data.object);
      return;
  }
}
