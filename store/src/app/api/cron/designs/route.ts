import { runDesignBot } from "@/server/design-bot";

/** Design bot, run every 20 minutes by the cron in custom-worker.ts. */
export async function GET(req: Request) {
  if (!process.env.CRON_SECRET || req.headers.get("authorization") !== `Bearer ${process.env.CRON_SECRET}`) {
    return new Response("Unauthorized", { status: 401 });
  }
  return Response.json(await runDesignBot());
}
