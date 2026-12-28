// Only the signature check: the full twilio package is too big for the Worker.
import { validateRequest } from "twilio/lib/webhooks/webhooks";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { appUrl } from "@/server/messaging";

const STOP_WORDS = new Set(["STOP", "STOPALL", "UNSUBSCRIBE", "CANCEL", "END", "QUIT", "OPTOUT", "REVOKE"]);

/**
 * Twilio "A message comes in" webhook. Twilio already blocks texts to people
 * who reply STOP; this keeps our customer records in sync so they're also
 * marked unsubscribed in the CRM.
 */
export async function POST(req: Request) {
  const token = process.env.TWILIO_AUTH_TOKEN;
  if (!token) return new Response("Not configured", { status: 503 });
  const form = await req.formData();
  const params = Object.fromEntries([...form.entries()].map(([k, v]) => [k, String(v)]));
  const signature = req.headers.get("x-twilio-signature") ?? "";
  // Validate against the public URL Twilio called (APP_URL), not the internal one.
  if (!validateRequest(token, signature, appUrl("/api/twilio/inbound"), params)) {
    return new Response("Bad signature", { status: 403 });
  }
  const word = (params.Body ?? "").trim().toUpperCase();
  if (STOP_WORDS.has(word) && params.From) {
    // The sending number is shared, so STOP applies to every business on it.
    await db
      .update(schema.customers)
      .set({ marketingOptIn: false, unsubscribedAt: new Date() })
      .where(eq(schema.customers.phone, params.From));
  }
  return new Response("<Response/>", { headers: { "content-type": "text/xml" } });
}
