import { parseStripeWebhook } from "@/server/stripe";
import { handleStripeEvent } from "@/server/stripe-events";

/**
 * Stripe webhook. In Stripe: Developers → Webhooks → add endpoint
 * https://attiregeeks.com/api/stripe/webhook with checkout.session.completed,
 * checkout.session.async_payment_succeeded, checkout.session.async_payment_failed,
 * checkout.session.expired and charge.refunded. Its signing secret goes in STRIPE_WEBHOOK_SECRET.
 */
export async function POST(req: Request) {
  const body = await req.text();
  let event;
  try {
    event = await parseStripeWebhook(body, req.headers.get("stripe-signature") ?? "");
  } catch {
    return new Response("Invalid signature", { status: 400 });
  }
  await handleStripeEvent(event);
  return Response.json({ received: true });
}
