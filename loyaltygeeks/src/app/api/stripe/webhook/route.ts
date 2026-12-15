import { handleStripeEvent, parseWebhook } from "@/server/payments";

/**
 * Stripe webhook. Create it in the Stripe Dashboard as a Connect endpoint
 * ("events on connected accounts") with checkout.session.* events, and put its
 * signing secret in STRIPE_WEBHOOK_SECRET.
 */
export async function POST(req: Request) {
  const body = await req.text();
  let event;
  try {
    event = await parseWebhook(body, req.headers.get("stripe-signature") ?? "");
  } catch {
    return new Response("Invalid signature", { status: 400 });
  }
  await handleStripeEvent(event);
  return Response.json({ received: true });
}
