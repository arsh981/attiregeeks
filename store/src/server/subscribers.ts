import "server-only";
import { desc, eq, isNull } from "drizzle-orm";
import { Resend } from "resend";
import { db, schema } from "@/db";
import type { Brand } from "@/lib/brand";

/**
 * Email marketing list. Sign-ups are kept in the store database (so nothing is
 * ever lost) and copied to Resend contacts, where the team writes and sends
 * newsletters ("Broadcasts", free up to 1,000 contacts). Resend adds the
 * unsubscribe link to every broadcast. Put the contacts in a segment by
 * setting RESEND_SEGMENT_ID.
 */
export async function addSubscriber(email: string, brand: Brand, source = "footer") {
  const address = email.trim().toLowerCase();
  await db
    .insert(schema.subscribers)
    .values({ email: address, brand, source })
    .onConflictDoNothing();
  await syncToResend(address);
}

/** Copy one subscriber to Resend. Safe to call again; returns false if Resend isn't set up or refused it. */
export async function syncToResend(email: string): Promise<boolean> {
  if (!process.env.RESEND_API_KEY) return false;
  const resend = new Resend(process.env.RESEND_API_KEY);
  const segment = process.env.RESEND_SEGMENT_ID?.trim();
  const { error } = await resend.contacts.create({ email, unsubscribed: false, ...(segment ? { segments: [{ id: segment }] } : {}) });
  // Already a contact: that's fine, they're on the list.
  if (error && !/already exists/i.test(error.message)) {
    console.error("Resend contact failed", error);
    return false;
  }
  await db.update(schema.subscribers).set({ resendSyncedAt: new Date() }).where(eq(schema.subscribers.email, email));
  return true;
}

/** Copy everyone Resend doesn't have yet (sign-ups from before Resend was set up). */
export async function syncAllToResend() {
  if (!process.env.RESEND_API_KEY) throw new Error("Add RESEND_API_KEY first (see the setup steps).");
  const rows = await db
    .select({ email: schema.subscribers.email })
    .from(schema.subscribers)
    .where(isNull(schema.subscribers.resendSyncedAt));
  let synced = 0;
  for (const r of rows) if (await syncToResend(r.email)) synced++;
  return { synced, failed: rows.length - synced };
}

export async function listSubscribers() {
  return db.select().from(schema.subscribers).orderBy(desc(schema.subscribers.createdAt));
}

export async function removeSubscriber(email: string) {
  await db.delete(schema.subscribers).where(eq(schema.subscribers.email, email));
}

export function subscribersCsv(rows: (typeof schema.subscribers.$inferSelect)[]) {
  const cell = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const lines = rows.map((r) => [r.email, r.brand, r.source, r.createdAt.toISOString()].map(cell).join(","));
  return ["email,brand,source,signed_up", ...lines].join("\n") + "\n";
}
