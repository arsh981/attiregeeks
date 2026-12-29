import "server-only";
import type Stripe from "stripe";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { envAdminEmails } from "@/lib/admin-emails";
import { statusGivesAccess } from "@/lib/plans";
import { SIGNAGE_DAYS_PER_PAYMENT, isSignagePrice } from "@/lib/signage-plans";
import { sendAccountEmail } from "./messaging";

/**
 * Emails the platform admins (PLATFORM_ADMIN_EMAILS) when a subscription payment fails and when a
 * subscription ends, for LoyaltyGeeks and for SignageGeeks (same Stripe account). The clothing
 * store's payments on that account are ignored.
 */
type Product = "LoyaltyGeeks" | "SignageGeeks";

const DAY = 86_400_000;
const date = (ms: number) => new Date(ms).toLocaleDateString("en-CA", { dateStyle: "long", timeZone: "America/Toronto" });
const money = (cents: number, currency: string) => `$${(cents / 100).toFixed(2)} ${currency.toUpperCase()}`;

/** Sends once per key. Throws if nobody got it, so Stripe delivers the event again later. */
async function alertAdmins(key: string, subject: string, lines: string[]) {
  const admins = envAdminEmails();
  if (!admins.length) {
    console.warn(`[billing] "${subject}" not sent: PLATFORM_ADMIN_EMAILS is empty`);
    return;
  }
  const claimed = await db.insert(schema.usageAlerts).values({ key }).onConflictDoNothing().returning();
  if (!claimed.length) return;
  let sent = false;
  try {
    for (const to of admins) sent = (await sendAccountEmail(to, subject, lines.join("\n"))) || sent;
  } finally {
    if (!sent) await db.delete(schema.usageAlerts).where(eq(schema.usageAlerts.key, key));
  }
  if (!sent) throw new Error("billing alert email wasn't sent");
}

function productOf(app: string | undefined, prices: (string | null | undefined)[]): Product | null {
  if (app === "loyaltygeeks") return "LoyaltyGeeks";
  return prices.some(isSignagePrice) ? "SignageGeeks" : null;
}

async function orgOf(orgId: string | undefined) {
  if (!orgId) return null;
  const [o] = await db
    .select({ name: schema.organizations.name, free: schema.organizations.freeViaClover })
    .from(schema.organizations)
    .where(eq(schema.organizations.id, orgId));
  return o ?? null;
}

/** A renewal couldn't be charged. One email per invoice, however many times Stripe retries it. */
export async function alertPaymentFailed(inv: Stripe.Invoice) {
  // The very first payment: the customer is still on the checkout page and nothing was turned on.
  if (inv.billing_reason === "subscription_create") return;
  const meta = inv.parent?.subscription_details?.metadata;
  const product = productOf(
    meta?.app,
    inv.lines.data.map((l) => {
      const p = l.pricing?.price_details?.price;
      return typeof p === "string" ? p : p?.id;
    }),
  );
  if (!product) return;
  const org = product === "LoyaltyGeeks" ? await orgOf(meta?.orgId) : null;
  const who = org?.name ?? inv.customer_name ?? inv.customer_email ?? "A customer";
  // A renewal invoice's period is the month before it, so it starts at the last payment.
  const pause = date(inv.period_start * 1000 + SIGNAGE_DAYS_PER_PAYMENT * DAY);
  await alertAdmins(`billing-failed:${inv.id}`, `${product}: payment failed for ${who}`, [
    `${who}${inv.customer_email ? ` (${inv.customer_email})` : ""} couldn't be charged ${money(inv.amount_due, inv.currency)} for ${product}.`,
    "",
    inv.next_payment_attempt
      ? `Stripe will try again on ${date(inv.next_payment_attempt * 1000)}.`
      : "Stripe won't try this payment again.",
    product === "SignageGeeks"
      ? `If it isn't paid, their screens pause by themselves around ${pause}.`
      : "They keep access while Stripe retries. If every try fails, Stripe cancels the plan and access stops.",
    "",
    ...(inv.hosted_invoice_url ? [`Payment page you can send them: ${inv.hosted_invoice_url}`] : []),
    `In Stripe: https://dashboard.stripe.com/invoices/${inv.id}`,
  ]);
}

/** A subscription ended (unpaid or cancelled). */
export async function alertSubscriptionEnded(sub: Stripe.Subscription) {
  if (statusGivesAccess(sub.status) || sub.status.startsWith("incomplete")) return;
  const product = productOf(sub.metadata?.app, sub.items.data.map((i) => i.price?.id));
  if (!product) return;
  const org = product === "LoyaltyGeeks" ? await orgOf(sub.metadata.orgId) : null;
  if (org?.free) return; // free through Clover: they keep access
  let who = org?.name;
  if (!who) {
    // The event only has the customer's id. The alert still goes out if Stripe can't be asked.
    const id = typeof sub.customer === "string" ? sub.customer : sub.customer.id;
    const { stripe } = await import("./stripe");
    who = await stripe()
      .customers.retrieve(id)
      .then((c) => (c.deleted ? undefined : (c.email ?? c.name ?? undefined)))
      .catch(() => undefined);
  }
  who ??= "A customer";
  const unpaid = sub.status === "unpaid" || sub.cancellation_details?.reason === "payment_failed";
  const effect =
    product === "LoyaltyGeeks"
      ? "Their access has stopped. Their data is kept, and subscribing again turns it back on."
      : `Their screens pause by themselves ${SIGNAGE_DAYS_PER_PAYMENT} days after their last payment, if they haven't already. See the exact date under Customers: ${process.env.HUB_URL ?? ""}/signage/`;
  const period = sub.items.data[0]?.current_period_end ?? "";
  await alertAdmins(`billing-ended:${sub.id}:${period}`, `${product}: ${who} is no longer subscribed`, [
    `${who}'s ${product} subscription ended ${unpaid ? "because the payment didn't go through" : "because it was cancelled"}.`,
    "",
    effect,
    "",
    `In Stripe: https://dashboard.stripe.com/subscriptions/${sub.id}`,
  ]);
}
