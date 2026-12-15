import { syncOpenPrintfulOrders } from "@/server/orders";

/** Daily (vercel.json): retry unsent Printful orders and pick up any tracking a webhook missed. */
export async function GET(req: Request) {
  if (!process.env.CRON_SECRET || req.headers.get("authorization") !== `Bearer ${process.env.CRON_SECRET}`) {
    return new Response("Unauthorized", { status: 401 });
  }
  return Response.json(await syncOpenPrintfulOrders());
}
