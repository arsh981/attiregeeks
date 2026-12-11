import "server-only";
import Stripe from "stripe";

let client: Stripe | null = null;

export function stripeEnabled() {
  return !!process.env.STRIPE_SECRET_KEY;
}

export function stripe() {
  if (!process.env.STRIPE_SECRET_KEY) throw new Error("Payments aren't set up yet (STRIPE_SECRET_KEY)");
  // fetch + Web Crypto so it runs on Cloudflare Workers as well as Node.
  client ??= new Stripe(process.env.STRIPE_SECRET_KEY, { httpClient: Stripe.createFetchHttpClient() });
  return client;
}

const cryptoProvider = Stripe.createSubtleCryptoProvider();

export async function parseStripeWebhook(rawBody: string, signature: string) {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret) throw new Error("STRIPE_WEBHOOK_SECRET not set");
  return stripe().webhooks.constructEventAsync(rawBody, signature, secret, undefined, cryptoProvider);
}
