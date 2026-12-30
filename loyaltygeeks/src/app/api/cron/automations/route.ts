import { cronKey } from "@/lib/cron-key";
import { runAllAutomations } from "@/server/automations";

/**
 * Daily scheduler hook, called by the Worker's cron trigger with `Authorization: Bearer <cronKey>`
 * (another cron service can call it with $CRON_SECRET).
 */
export async function POST(req: Request) {
  const secret = cronKey({ CRON_SECRET: process.env.CRON_SECRET, DATABASE_URL: process.env.DATABASE_URL });
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }
  const results = await runAllAutomations();
  return Response.json({ ok: true, results });
}

export const GET = POST;
