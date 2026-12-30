import { createHash } from "node:crypto";

/**
 * Password the Worker's daily timer uses to call /api/cron/automations. Without a CRON_SECRET it is
 * derived from the database address, which only the server knows, so nothing extra has to be set up.
 */
export function cronKey(env: { CRON_SECRET?: string; DATABASE_URL?: string }): string | null {
  if (env.CRON_SECRET) return env.CRON_SECRET;
  if (env.DATABASE_URL) return createHash("sha256").update(`lg-cron:${env.DATABASE_URL}`).digest("hex");
  return null;
}
