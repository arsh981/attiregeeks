import { timingSafeEqual } from "node:crypto";
import { ownerMessageTime, recordInbound, validWebhookSignature } from "@/server/whatsapp";

/** Meta checks the webhook URL once when you save it: echo the challenge if the verify token matches. */
export async function GET(req: Request) {
  const p = new URL(req.url).searchParams;
  const token = process.env.WHATSAPP_VERIFY_TOKEN ?? "";
  const given = p.get("hub.verify_token") ?? "";
  if (p.get("hub.mode") !== "subscribe" || !token || given.length !== token.length || !timingSafeEqual(Buffer.from(given), Buffer.from(token))) {
    return new Response("Forbidden", { status: 403 });
  }
  return new Response(p.get("hub.challenge") ?? "", { status: 200 });
}

/** Incoming WhatsApp messages: we only note when the owner last wrote (keeps messages free). */
export async function POST(req: Request) {
  const raw = await req.text();
  if (!validWebhookSignature(raw, req.headers.get("x-hub-signature-256"))) return new Response("Forbidden", { status: 403 });
  let payload: Parameters<typeof ownerMessageTime>[0] = {};
  try {
    payload = JSON.parse(raw);
  } catch {
    return new Response("Bad request", { status: 400 });
  }
  const at = ownerMessageTime(payload);
  if (at) await recordInbound(at);
  return Response.json({ received: true });
}
