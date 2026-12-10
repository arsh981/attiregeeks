import { runAllAutomations } from "@/server/automations";

/**
 * Hourly scheduler hook. Call with header `Authorization: Bearer $CRON_SECRET`
 * (e.g. from Vercel Cron or any cron service).
 */
export async function POST(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }
  const results = await runAllAutomations();
  return Response.json({ ok: true, results });
}

export const GET = POST;
