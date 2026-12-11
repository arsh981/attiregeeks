import { timingSafeEqual } from "node:crypto";
import { refreshFromPrintful } from "@/server/orders";

/**
 * Printful webhook (registered by the "Connect Printful" button in /admin).
 * Printful doesn't sign webhooks, so the URL carries a secret and we never
 * trust the payload: we only take the order id from it and re-read the order
 * from Printful's API.
 */
export async function POST(req: Request) {
  const secret = process.env.PRINTFUL_WEBHOOK_SECRET ?? "";
  const given = new URL(req.url).searchParams.get("secret") ?? "";
  if (!secret || given.length !== secret.length || !timingSafeEqual(Buffer.from(given), Buffer.from(secret))) {
    return new Response("Forbidden", { status: 403 });
  }
  const payload = (await req.json().catch(() => null)) as { type?: string; data?: { order?: { external_id?: string } } } | null;
  const externalId = payload?.data?.order?.external_id;
  if (externalId) await refreshFromPrintful(externalId);
  return Response.json({ received: true });
}
