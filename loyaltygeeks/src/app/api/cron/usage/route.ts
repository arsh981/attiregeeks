import { cronKey } from "@/lib/cron-key";
import { sendAccountEmail } from "@/server/messaging";
import { checkDatabaseUsage } from "@/server/usage-limits";

/** Daily plan usage check, called by the Worker's cron trigger with `Authorization: Bearer <cronKey>`. */
export async function POST(req: Request) {
  const secret = cronKey({ CRON_SECRET: process.env.CRON_SECRET, DATABASE_URL: process.env.DATABASE_URL });
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }
  const usage = await checkDatabaseUsage(sendAccountEmail);
  console.log(`[usage] ${JSON.stringify(usage)}`);
  return Response.json({ ok: true, usage });
}
