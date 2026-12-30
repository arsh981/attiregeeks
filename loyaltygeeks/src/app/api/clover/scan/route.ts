import { handleCloverScan, ScanError } from "@/server/clover";

/**
 * Card scans from the LoyaltyGeeks app on Clover devices.
 *
 * POST { merchantId, code, orderId? } with "Authorization: Bearer <the device's Clover token>".
 * Answers { customer: { id, name, points }, attached } or { error, message }.
 * "not_a_card" means the scan wasn't one of our cards (e.g. a product barcode): the app stays quiet.
 */
export async function POST(req: Request) {
  const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
  let body: { merchantId?: unknown; code?: unknown; orderId?: unknown };
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "bad_request", message: "Bad JSON" }, { status: 400 });
  }
  const merchantId = typeof body.merchantId === "string" ? body.merchantId : "";
  const code = typeof body.code === "string" ? body.code.slice(0, 500) : "";
  const orderId = typeof body.orderId === "string" && body.orderId ? body.orderId : null;
  if (!code) return Response.json({ error: "bad_request", message: "Nothing scanned" }, { status: 400 });

  try {
    return Response.json(await handleCloverScan({ merchantId, token, code, orderId }));
  } catch (err) {
    if (err instanceof ScanError) return Response.json({ error: err.code, message: err.message }, { status: err.status });
    console.error("[clover] scan failed", merchantId, err instanceof Error ? err.message : err);
    return Response.json({ error: "failed", message: "Couldn't reach Clover. Try again." }, { status: 502 });
  }
}
