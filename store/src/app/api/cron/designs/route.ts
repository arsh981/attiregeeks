import { runDesignBot } from "@/server/design-bot";

/** Daily design bot, run hourly at :15 by the cron in custom-worker.ts. */
export async function GET(req: Request) {
  if (!process.env.CRON_SECRET || req.headers.get("authorization") !== `Bearer ${process.env.CRON_SECRET}`) {
    return new Response("Unauthorized", { status: 401 });
  }
  return Response.json(await runDesignBot());
}
