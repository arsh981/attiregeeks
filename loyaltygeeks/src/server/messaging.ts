import "server-only";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { eq } from "drizzle-orm";
import { Resend } from "resend";
import { schema, db } from "@/db";
import { checkEmailQuota } from "./usage-limits";

export type OutgoingMessage = {
  orgId: string;
  customerId: string | null;
  channel: "email" | "sms";
  to: string;
  subject?: string | null;
  body: string;
  automationType?: "win_back" | "birthday" | "review_request" | null;
  dedupeKey?: string | null;
};

export type DeliveryResult = { ok: true; providerId: string } | { ok: false; error: string; retryable?: boolean };

export type Transport = {
  email?: (m: { from: string; to: string; subject: string; text: string; headers: Record<string, string> }) => Promise<DeliveryResult>;
  sms?: (m: { to: string; body: string }) => Promise<DeliveryResult>;
};

export function appUrl(path = "") {
  return `${process.env.APP_URL ?? "http://localhost:3000"}${path}`;
}

// ---------- Providers ----------

function resendTransport(): Transport["email"] {
  const key = process.env.RESEND_API_KEY;
  if (!key) return undefined;
  const resend = new Resend(key);
  return async (m) => {
    const { data, error, headers } = await resend.emails.send({
      from: m.from,
      to: m.to,
      subject: m.subject,
      text: m.text,
      headers: m.headers,
    });
    // Warns the admins at 85% of the email plan. A problem here must never fail the email itself.
    await checkEmailQuota(headers, sendAccountEmail).catch((e) => console.error("[usage] email limit check failed:", e));
    if (error || !data) return { ok: false, error: error?.message ?? "Email provider error" };
    return { ok: true, providerId: data.id };
  };
}

function twilioTransport(): Transport["sms"] {
  const sid = process.env.TWILIO_ACCOUNT_SID;
  const token = process.env.TWILIO_AUTH_TOKEN;
  const messagingServiceSid = process.env.TWILIO_MESSAGING_SERVICE_SID;
  const from = process.env.TWILIO_FROM_NUMBER;
  if (!sid || !token || (!messagingServiceSid && !from)) return undefined;
  // Plain API call: the twilio package adds megabytes to the Worker and slows its
  // startup, which Cloudflare limits to 1 second.
  return async (m) => {
    try {
      const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
        method: "POST",
        headers: { authorization: `Basic ${Buffer.from(`${sid}:${token}`).toString("base64")}` },
        body: new URLSearchParams({
          To: m.to,
          Body: m.body,
          ...(messagingServiceSid ? { MessagingServiceSid: messagingServiceSid } : { From: from! }),
        }),
        signal: AbortSignal.timeout(30_000),
      });
      const data = (await res.json().catch(() => null)) as { sid?: string; message?: string } | null;
      if (!res.ok || !data?.sid) return { ok: false, error: data?.message ?? `SMS provider error (${res.status})` };
      return { ok: true, providerId: data.sid };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : "SMS provider error" };
    }
  };
}

let override: Transport | null = null;
/** Tests swap in a fake transport. */
export function setTransportForTests(t: Transport | null) {
  override = t;
}
function transport(): Transport {
  return override ?? { email: resendTransport(), sms: twilioTransport() };
}

/** Account emails (password resets). Not tied to a business and not logged in the outbox. */
export async function sendAccountEmail(to: string, subject: string, text: string): Promise<boolean> {
  const send = transport().email;
  if (!send) return false;
  const r = await send({ from: `LoyaltyGeeks <${process.env.EMAIL_FROM_ADDRESS ?? "hello@example.com"}>`, to, subject, text, headers: {} });
  if (!r.ok) console.error("[email] account email failed:", r.error);
  return r.ok;
}

export function deliveryConfigured() {
  const t = transport();
  return { email: !!t.email, sms: !!t.sms };
}

/** The channel that can really reach this customer now, or null. `prefer` wins when both work. */
export function reachableBy(c: { email: string | null; phone: string | null }, prefer: "email" | "sms"): "email" | "sms" | null {
  const can = deliveryConfigured();
  const ok = { email: can.email && !!c.email, sms: can.sms && !!c.phone };
  if (ok[prefer]) return prefer;
  const other = prefer === "email" ? "sms" : "email";
  return ok[other] ? other : null;
}

// ---------- Unsubscribe links ----------

function secret() {
  const s = process.env.UNSUBSCRIBE_SECRET ?? process.env.CRON_SECRET;
  if (s) return s;
  // Never fall back to a public constant when a real database is configured.
  if (process.env.DATABASE_URL) return createHash("sha256").update(`lg-unsub:${process.env.DATABASE_URL}`).digest("hex");
  return "dev-unsubscribe-secret";
}
export function unsubscribeToken(customerId: string) {
  return createHmac("sha256", secret()).update(`unsub:${customerId}`).digest("base64url").slice(0, 32);
}
export function verifyUnsubscribeToken(customerId: string, token: string) {
  const want = Buffer.from(unsubscribeToken(customerId));
  const got = Buffer.from(token);
  return want.length === got.length && timingSafeEqual(want, got);
}
export function unsubscribeUrl(customerId: string) {
  return appUrl(`/u/${customerId}?t=${unsubscribeToken(customerId)}`);
}

/** Stop all messages to a customer (email link or SMS STOP). */
export async function unsubscribeCustomer(customerId: string) {
  await db
    .update(schema.customers)
    .set({ marketingOptIn: false, unsubscribedAt: new Date() })
    .where(eq(schema.customers.id, customerId));
}

// ---------- Sending ----------

/**
 * Every customer message goes through here. It's written to the outbox first
 * (so there's a record and dedupe works), then handed to Resend (email) or
 * Twilio (SMS). If a provider isn't set up yet, the message stays "queued".
 *
 * Returns false when the dedupe key was already used or the customer has
 * unsubscribed (message not sent).
 */
export async function sendMessage(msg: OutgoingMessage): Promise<boolean> {
  let businessName = "";
  if (msg.customerId) {
    const [row] = await db
      .select({ unsubscribedAt: schema.customers.unsubscribedAt, orgName: schema.organizations.name })
      .from(schema.customers)
      .innerJoin(schema.organizations, eq(schema.organizations.id, schema.customers.orgId))
      .where(eq(schema.customers.id, msg.customerId));
    if (row?.unsubscribedAt) return false;
    businessName = row?.orgName ?? "";
  }
  if (!businessName) {
    const [org] = await db.select({ name: schema.organizations.name }).from(schema.organizations).where(eq(schema.organizations.id, msg.orgId));
    businessName = org?.name ?? "LoyaltyGeeks";
  }

  // Compliance footers: opt-out on every SMS, unsubscribe link on every email.
  const body =
    msg.channel === "sms"
      ? `${businessName}: ${msg.body} Reply STOP to opt out.`
      : msg.customerId
        ? `${msg.body}\n\n—\n${businessName}\nUnsubscribe: ${unsubscribeUrl(msg.customerId)}`
        : msg.body;

  const inserted = await db
    .insert(schema.messages)
    .values({
      orgId: msg.orgId,
      customerId: msg.customerId,
      channel: msg.channel,
      to: msg.to,
      subject: msg.subject ?? null,
      body,
      automationType: msg.automationType ?? null,
      dedupeKey: msg.dedupeKey ?? null,
    })
    .onConflictDoNothing({ target: schema.messages.dedupeKey })
    .returning({ id: schema.messages.id });
  if (!inserted.length) return false;
  await deliver(inserted[0].id, businessName);
  return true;
}

/** Try to deliver one outbox message. Safe to call again for queued/failed ones. */
export async function deliver(messageId: string, businessName?: string) {
  const [m] = await db.select().from(schema.messages).where(eq(schema.messages.id, messageId));
  if (!m || m.status === "sent") return;
  const t = transport();
  let result: DeliveryResult;
  if (m.channel === "email") {
    if (!t.email) return void (await markQueued(m.id, "Email provider not set up (RESEND_API_KEY)"));
    const fromAddress = process.env.EMAIL_FROM_ADDRESS ?? "hello@example.com";
    const name = (businessName ?? "LoyaltyGeeks").replace(/[<>"]/g, "");
    const headers: Record<string, string> = {};
    if (m.customerId) {
      headers["List-Unsubscribe"] = `<${appUrl(`/api/unsubscribe?c=${m.customerId}&t=${unsubscribeToken(m.customerId)}`)}>`;
      headers["List-Unsubscribe-Post"] = "List-Unsubscribe=One-Click";
    }
    result = await t.email({ from: `${name} <${fromAddress}>`, to: m.to, subject: m.subject ?? name, text: m.body, headers });
  } else {
    if (!t.sms) return void (await markQueued(m.id, "SMS provider not set up (TWILIO_*)"));
    result = await t.sms({ to: m.to, body: m.body });
  }
  await db
    .update(schema.messages)
    .set(
      result.ok
        ? { status: "sent", providerId: result.providerId, sentAt: new Date(), error: null }
        : { status: "failed", error: result.error.slice(0, 500) },
    )
    .where(eq(schema.messages.id, m.id));
}

async function markQueued(id: string, error: string) {
  await db.update(schema.messages).set({ status: "queued", error }).where(eq(schema.messages.id, id));
}
