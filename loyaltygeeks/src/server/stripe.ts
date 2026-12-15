import "server-only";
import Stripe from "stripe";

/**
 * One Stripe client for the platform account (STRIPE_SECRET_KEY), used for both
 * customer order payments (Connect) and LoyaltyGeeks plan billing. Uses fetch and
 * Web Crypto so it runs on Cloudflare Workers as well as Node.
 */
let client: Stripe | null = null;

export function stripeEnabled() {
  return !!process.env.STRIPE_SECRET_KEY;
}

export function stripe() {
  if (!process.env.STRIPE_SECRET_KEY) throw new Error("Stripe isn't set up yet (STRIPE_SECRET_KEY)");
  client ??= new Stripe(process.env.STRIPE_SECRET_KEY, { httpClient: Stripe.createFetchHttpClient() });
  return client;
}

const cryptoProvider = Stripe.createSubtleCryptoProvider();

/** Verify a webhook with the given endpoint signing secret. */
export async function verifyStripeWebhook(rawBody: string, signature: string, secret: string | undefined) {
  if (!secret) throw new Error("Webhook signing secret not set");
  return stripe().webhooks.constructEventAsync(rawBody, signature, secret, undefined, cryptoProvider);
}
