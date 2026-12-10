import "server-only";
import { schema, db } from "@/db";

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

/**
 * Every customer message goes through here and is written to the outbox first.
 * Delivery providers (e.g. an email API and an SMS API) plug in below; until
 * one is configured, messages stay in the outbox marked "queued" so nothing is
 * sent to real customers by accident.
 *
 * Returns false when the dedupe key was already used (message skipped).
 */
export async function sendMessage(msg: OutgoingMessage): Promise<boolean> {
  const inserted = await db
    .insert(schema.messages)
    .values({
      orgId: msg.orgId,
      customerId: msg.customerId,
      channel: msg.channel,
      to: msg.to,
      subject: msg.subject ?? null,
      body: msg.body,
      automationType: msg.automationType ?? null,
      dedupeKey: msg.dedupeKey ?? null,
    })
    .onConflictDoNothing({ target: schema.messages.dedupeKey })
    .returning({ id: schema.messages.id });
  if (!inserted.length) return false;
  // TODO(delivery): hand off to the email/SMS provider once Arsh picks one.
  return true;
}

export function appUrl(path = "") {
  return `${process.env.APP_URL ?? "http://localhost:3000"}${path}`;
}
