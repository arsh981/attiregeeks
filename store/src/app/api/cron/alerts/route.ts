import { sendUrgentAlerts } from "@/server/owner-reports";

/** Hourly urgent alerts for the owner (cron in custom-worker.ts). */
export async function GET(req: Request) {
  if (!process.env.CRON_SECRET || req.headers.get("authorization") !== `Bearer ${process.env.CRON_SECRET}`) {
    return new Response("Unauthorized", { status: 401 });
  }
  return Response.json(await sendUrgentAlerts());
}
