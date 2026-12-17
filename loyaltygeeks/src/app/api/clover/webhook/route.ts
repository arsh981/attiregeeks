import { parseCloverWebhook, safeEqual } from "@/lib/clover";
import { handleCloverEvents } from "@/server/clover";

/**
 * Clover webhook (one URL for every merchant on the app). Set it in the Clover developer
 * dashboard under App Settings > Webhooks with Orders and Payments ticked.
 *
 * When you press "Send Verification Code", Clover posts { verificationCode }. It is written
 * to the Worker logs (Observability) so you can paste it back into the Clover dashboard.
 */
export async function POST(req: Request) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return new Response("Bad JSON", { status: 400 });
  }
  const code = (body as { verificationCode?: unknown })?.verificationCode;
  if (typeof code === "string") {
    console.log(`[clover] webhook verification code: ${code}`);
    return Response.json({ received: true });
  }

  const expected = process.env.CLOVER_WEBHOOK_AUTH_CODE?.trim();
  const got = req.headers.get("x-clover-auth") ?? "";
  if (!expected || !safeEqual(got, expected)) return new Response("Unauthorized", { status: 401 });

  const { failed } = await handleCloverEvents(parseCloverWebhook(body));
  // A 500 makes Clover send it again later; repeats are safe because points only move by the difference.
  if (failed) return new Response("Some updates failed", { status: 500 });
  return Response.json({ received: true });
}
