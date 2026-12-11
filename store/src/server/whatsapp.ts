import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";

/**
 * WhatsApp messages to the owner through Meta's WhatsApp Cloud API.
 *
 * Kept at $0: Meta only lets a business send a free-form message within 24
 * hours of the person's last message to it (the "customer service window"),
 * and the first 1,000 of those a month are free. Outside the window Meta
 * requires a paid template, so we don't send at all; email still goes out.
 * The owner reopens the window by replying anything on WhatsApp.
 */
const GRAPH = "https://graph.facebook.com/v23.0";
const LAST_INBOUND = "whatsapp:last_inbound";
/** A little under Meta's 24 hours so a message is never sent just as the window closes. */
export const WINDOW_MS = 23.5 * 60 * 60 * 1000;

export function whatsappEnabled() {
  return !!(process.env.WHATSAPP_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID && ownerNumber());
}

/** The owner's number in international format without "+" or spaces, e.g. 17789099555. */
export function ownerNumber() {
  return (process.env.WHATSAPP_ALERTS_TO ?? "").replace(/\D/g, "");
}

export async function lastInboundAt(): Promise<Date | null> {
  const [row] = await db.select().from(schema.notices).where(eq(schema.notices.key, LAST_INBOUND));
  return row?.at ?? null;
}

export async function recordInbound(at = new Date()) {
  await db
    .insert(schema.notices)
    .values({ key: LAST_INBOUND, at })
    .onConflictDoUpdate({ target: schema.notices.key, set: { at: sql`max(${schema.notices.at}, excluded.at)` } });
}

export async function windowOpen(now = new Date()) {
  const last = await lastInboundAt();
  return !!last && now.getTime() - last.getTime() < WINDOW_MS;
}

export type WhatsAppResult = "sent" | "off" | "window_closed" | "failed";

/** Send a text to the owner, only when it's free (see above). */
export async function sendWhatsApp(text: string, now = new Date()): Promise<WhatsAppResult> {
  if (!whatsappEnabled()) return "off";
  // With the webhook set up we know when the owner last wrote and skip sends
  // Meta would refuse. Without it (e.g. an unpublished Meta app, which gets no
  // real webhooks) we just try: Meta rejects a free-form message outside the
  // window (error 131047) and doesn't charge for it.
  if (process.env.WHATSAPP_APP_SECRET && !(await windowOpen(now))) {
    console.info("WhatsApp not sent: owner hasn't messaged in 24h, so it would cost money");
    return "window_closed";
  }
  const body = text.length > 4000 ? `${text.slice(0, 3990)}\n…` : text;
  const res = await fetch(`${GRAPH}/${process.env.WHATSAPP_PHONE_NUMBER_ID}/messages`, {
    method: "POST",
    headers: { authorization: `Bearer ${process.env.WHATSAPP_TOKEN}`, "content-type": "application/json" },
    body: JSON.stringify({ messaging_product: "whatsapp", to: ownerNumber(), type: "text", text: { body, preview_url: false } }),
  });
  if (!res.ok) {
    const detail = await res.text();
    if (detail.includes("131047")) {
      console.info("WhatsApp not sent: outside Meta's 24-hour window. Message the store number to reopen it.");
      return "window_closed";
    }
    console.error("WhatsApp failed", res.status, detail);
    return "failed";
  }
  return "sent";
}

/** Meta signs webhook bodies with the app secret (X-Hub-Signature-256: sha256=<hex>). */
export function validWebhookSignature(rawBody: string, header: string | null) {
  const secret = process.env.WHATSAPP_APP_SECRET;
  if (!secret || !header?.startsWith("sha256=")) return false;
  const expected = createHmac("sha256", secret).update(rawBody).digest("hex");
  const given = header.slice(7);
  return given.length === expected.length && timingSafeEqual(Buffer.from(given), Buffer.from(expected));
}

type WebhookPayload = {
  entry?: { changes?: { value?: { messages?: { from?: string; timestamp?: string }[] } }[] }[];
};

/** Did the owner send us a message in this webhook? Returns when, or null. */
export function ownerMessageTime(payload: WebhookPayload): Date | null {
  const owner = ownerNumber();
  let latest: Date | null = null;
  for (const e of payload.entry ?? [])
    for (const c of e.changes ?? [])
      for (const m of c.value?.messages ?? []) {
        if (!owner || (m.from ?? "").replace(/\D/g, "") !== owner) continue;
        const t = m.timestamp ? new Date(Number(m.timestamp) * 1000) : new Date();
        if (!latest || t > latest) latest = t;
      }
  return latest;
}

/**
 * Register the sending number with the Cloud API (fixes Meta error 133010
 * "Account not registered"). The PIN becomes the number's two-step PIN.
 */
export async function registerNumber(pin: string): Promise<{ ok: boolean; detail: string }> {
  if (!process.env.WHATSAPP_TOKEN || !process.env.WHATSAPP_PHONE_NUMBER_ID) return { ok: false, detail: "WHATSAPP_TOKEN and WHATSAPP_PHONE_NUMBER_ID must be set first" };
  const res = await fetch(`${GRAPH}/${process.env.WHATSAPP_PHONE_NUMBER_ID}/register`, {
    method: "POST",
    headers: { authorization: `Bearer ${process.env.WHATSAPP_TOKEN}`, "content-type": "application/json" },
    body: JSON.stringify({ messaging_product: "whatsapp", pin }),
  });
  const text = await res.text();
  let detail = text;
  try {
    detail = (JSON.parse(text) as { error?: { message?: string } }).error?.message ?? (res.ok ? "registered" : text);
  } catch {}
  return { ok: res.ok, detail };
}
