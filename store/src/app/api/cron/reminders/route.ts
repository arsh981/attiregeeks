import { sendReminders } from "@/server/reminders";

/** Hourly cart and "still thinking it over?" reminders (cron in custom-worker.ts). */
export async function GET(req: Request) {
  if (!process.env.CRON_SECRET || req.headers.get("authorization") !== `Bearer ${process.env.CRON_SECRET}`) {
    return new Response("Unauthorized", { status: 401 });
  }
  return Response.json(await sendReminders());
}
