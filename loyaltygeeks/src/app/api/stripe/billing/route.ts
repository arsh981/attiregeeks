import { handleBillingEvent, parseBillingWebhook } from "@/server/billing";

/** Stripe webhook for LoyaltyGeeks plan subscriptions (platform account, not Connect). */
export async function POST(req: Request) {
  const sig = req.headers.get("stripe-signature");
  if (!sig) return new Response("Missing signature", { status: 400 });
  const body = await req.text();
  let event;
  try {
    event = await parseBillingWebhook(body, sig);
  } catch (e) {
    console.error("billing webhook: bad signature", e instanceof Error ? e.message : e);
    return new Response("Bad signature", { status: 400 });
  }
  try {
    await handleBillingEvent(event);
  } catch (e) {
    console.error("billing webhook: handler failed", event.type, e);
    return new Response("Handler failed", { status: 500 });
  }
  return Response.json({ received: true });
}
