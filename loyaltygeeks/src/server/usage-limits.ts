import "server-only";
import { eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { envAdminEmails } from "@/lib/admin-emails";

/**
 * Emails the platform admins (PLATFORM_ADMIN_EMAILS) once when a hosting plan is 85% used, so
 * there's time to upgrade before Resend or Neon stops working.
 * - Emails: read from Resend's answer to every send, because the daily limit can fill up within hours.
 * - Database: checked by the daily cron (/api/cron/usage).
 */
export const WARN_AT = 0.85;

/** Free plan limits. After an upgrade set RESEND_MONTHLY_LIMIT / NEON_*_LIMIT_* to the new plan's numbers. */
const RESEND_FREE = { daily: 100, monthly: 3000 };
const NEON_FREE = { storageGb: 1, computeHours: 100, egressGb: 5 };

const GB = 1e9;

function limitFrom(name: string, fallback: number) {
  const n = Number(process.env[name]);
  return n > 0 ? n : fallback;
}

type Usage = {
  /** Names the limit and its period, e.g. "resend-daily:2026-12-28". One warning is sent per key. */
  key: string;
  name: string;
  used: number;
  limit: number;
  unit: string;
  consequence: string;
  upgradeUrl: string;
};

type Send = (to: string, subject: string, text: string) => Promise<boolean>;

const show = (n: number) => (n >= 100 ? Math.round(n) : Math.round(n * 100) / 100).toLocaleString("en-US");

/** Sends the warning if this limit is 85% used and nobody was told yet this period. Returns true when sent. */
export async function warnIfNearLimit(u: Usage, send: Send): Promise<boolean> {
  if (!(u.used >= u.limit * WARN_AT)) return false;
  const admins = envAdminEmails();
  if (!admins.length) {
    console.warn(`[usage] ${u.name} at ${show(u.used)} of ${show(u.limit)}, but PLATFORM_ADMIN_EMAILS is empty`);
    return false;
  }
  // Claimed before sending: the warning is an email too, and must not trigger another warning.
  const claimed = await db.insert(schema.usageAlerts).values({ key: u.key }).onConflictDoNothing().returning();
  if (!claimed.length) return false;
  const percent = Math.floor((u.used / u.limit) * 100);
  const text = [
    `${u.name}: ${show(u.used)} of ${show(u.limit)} ${u.unit} used (${percent}%).`,
    "",
    u.consequence,
    "",
    `Upgrade: ${u.upgradeUrl}`,
  ].join("\n");
  let sent = false;
  for (const to of admins) sent = (await send(to, `${u.name} is ${percent}% used`, text)) || sent;
  // Nobody got it: forget the claim so the next check tries again.
  if (!sent) await db.delete(schema.usageAlerts).where(eq(schema.usageAlerts.key, u.key));
  return sent;
}

/**
 * Reads the used counts Resend returns with each send. They cover the whole Resend account,
 * the clothing store's emails included. The daily count is only sent on the free plan.
 */
export async function checkEmailQuota(headers: Record<string, string> | null | undefined, send: Send, now = new Date()) {
  const count = (name: string) => {
    const raw = headers?.[name];
    return raw === undefined || raw === "" ? NaN : Number(raw);
  };
  const daily = count("x-resend-daily-quota");
  const monthly = count("x-resend-monthly-quota");
  const day = now.toISOString().slice(0, 10);
  const free = !Number.isNaN(daily);
  const monthlyLimit = limitFrom("RESEND_MONTHLY_LIMIT", free ? RESEND_FREE.monthly : 0);
  const common = { unit: "emails", upgradeUrl: "https://resend.com/settings/billing" };
  if (free) {
    await warnIfNearLimit(
      {
        ...common,
        key: `resend-daily:${day}`,
        name: "Daily email limit (Resend)",
        used: daily,
        limit: RESEND_FREE.daily,
        consequence: "At the limit, emails stop until midnight UTC, including password resets and store order emails.",
      },
      send,
    );
  }
  if (monthlyLimit && !Number.isNaN(monthly)) {
    await warnIfNearLimit(
      {
        ...common,
        key: `resend-monthly:${day.slice(0, 7)}`,
        name: "Monthly email limit (Resend)",
        used: monthly,
        limit: monthlyLimit,
        consequence: "At the limit, emails can stop until the monthly count resets, including password resets and store order emails.",
      },
      send,
    );
  }
}

/** Size of every database on the server that we may read. */
async function storageBytes() {
  const [row] = (await db.execute(
    sql`select coalesce(sum(pg_database_size(datname)) filter (where has_database_privilege(datname, 'CONNECT')), 0)::text as bytes from pg_database`,
  )) as unknown as { bytes: string }[];
  return Number(row.bytes);
}

type NeonProject = { compute_time_seconds?: number; data_transfer_bytes?: number; consumption_period_end?: string };

/** This period's compute and traffic from Neon, or null when NEON_API_KEY isn't set. */
async function neonProject(): Promise<NeonProject | null> {
  const key = process.env.NEON_API_KEY?.trim();
  const id = process.env.NEON_PROJECT_ID?.trim();
  if (!key || !id) return null;
  const res = await fetch(`https://console.neon.tech/api/v2/projects/${encodeURIComponent(id)}`, {
    headers: { authorization: `Bearer ${key}`, accept: "application/json" },
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error(`Neon usage check failed (${res.status})`);
  return ((await res.json()) as { project: NeonProject }).project;
}

/** Daily check of the database plan. */
export async function checkDatabaseUsage(send: Send, now = new Date()) {
  const month = now.toISOString().slice(0, 7);
  const upgradeUrl = "https://console.neon.tech/app/billing";
  const storageGb = (await storageBytes()) / GB;
  await warnIfNearLimit(
    {
      key: `neon-storage:${month}`,
      name: "Database storage (Neon)",
      used: storageGb,
      limit: limitFrom("NEON_STORAGE_LIMIT_GB", NEON_FREE.storageGb),
      unit: "GB",
      consequence: "At the limit, LoyaltyGeeks can't save new customers, points or orders.",
      upgradeUrl,
    },
    send,
  );

  const project = await neonProject();
  if (!project) return { storageGb, computeHours: null, egressGb: null };
  const period = project.consumption_period_end?.slice(0, 10) ?? month;
  const consequence = "At the limit, Neon pauses the database and LoyaltyGeeks stops working until next month or an upgrade.";
  const computeHours = (project.compute_time_seconds ?? 0) / 3600;
  const egressGb = (project.data_transfer_bytes ?? 0) / GB;
  await warnIfNearLimit(
    {
      key: `neon-compute:${period}`,
      name: "Database running time (Neon)",
      used: computeHours,
      limit: limitFrom("NEON_COMPUTE_LIMIT_HOURS", NEON_FREE.computeHours),
      unit: "compute hours",
      consequence,
      upgradeUrl,
    },
    send,
  );
  await warnIfNearLimit(
    {
      key: `neon-egress:${period}`,
      name: "Database traffic (Neon)",
      used: egressGb,
      limit: limitFrom("NEON_EGRESS_LIMIT_GB", NEON_FREE.egressGb),
      unit: "GB",
      consequence,
      upgradeUrl,
    },
    send,
  );
  return { storageGb, computeHours, egressGb };
}
