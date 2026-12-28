import "server-only";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { ownerEmails } from "./config";

/** Resend's free plan. The daily count is only returned on that plan, so an upgrade switches this off. */
const FREE = { daily: 100, monthly: 3000 };
const WARN_AT = 0.85;

type Send = (email: { to: string[]; subject: string; text: string }) => Promise<boolean>;

/**
 * Emails the owner once a day / month when the Resend account (shared with LoyaltyGeeks) is 85% used.
 * Uses the counts Resend returns with every send. Never throws: the email being sent matters more.
 */
export async function warnNearEmailLimit(headers: Record<string, string> | null | undefined, send: Send, now = new Date()) {
  try {
    if (!headers?.["x-resend-daily-quota"]) return;
    const to = ownerEmails();
    if (!to.length) return;
    const day = now.toISOString().slice(0, 10);
    const limits = [
      { key: `email-limit:day:${day}`, name: "Daily", used: Number(headers["x-resend-daily-quota"]), limit: FREE.daily, resets: "midnight UTC" },
      { key: `email-limit:month:${day.slice(0, 7)}`, name: "Monthly", used: Number(headers["x-resend-monthly-quota"]), limit: FREE.monthly, resets: "the monthly count resets" },
    ];
    for (const l of limits) {
      if (!(l.used >= l.limit * WARN_AT)) continue;
      // Claimed before sending: this warning is an email too, and must not trigger another one.
      const claimed = await db.insert(schema.notices).values({ key: l.key, at: now }).onConflictDoNothing().returning();
      if (!claimed.length) continue;
      const percent = Math.floor((l.used / l.limit) * 100);
      const ok = await send({
        to,
        subject: `${l.name} email limit (Resend) is ${percent}% used`,
        text: `${l.used} of ${l.limit} emails used, AttireGeeks and LoyaltyGeeks together.\n\nAt the limit, emails can stop until ${l.resets}, including order emails and password resets.\n\nUpgrade: https://resend.com/settings/billing`,
      });
      if (!ok) await db.delete(schema.notices).where(eq(schema.notices.key, l.key));
    }
  } catch (e) {
    console.error("Email limit check failed", e);
  }
}
