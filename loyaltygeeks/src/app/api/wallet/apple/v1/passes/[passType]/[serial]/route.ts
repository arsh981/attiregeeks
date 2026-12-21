import { appleConfig, buildApplePass, checkAppleAuth, getCardData } from "@/server/wallet";

/** Apple Wallet web service: the latest version of a pass. */
export async function GET(req: Request, ctx: RouteContext<"/api/wallet/apple/v1/passes/[passType]/[serial]">) {
  const { passType, serial } = await ctx.params;
  const cfg = appleConfig();
  if (!cfg || passType !== cfg.passTypeId) return new Response(null, { status: 404 });
  if (!checkAppleAuth(serial, req.headers.get("authorization"))) return new Response(null, { status: 401 });
  const data = await getCardData(serial);
  if (!data) return new Response(null, { status: 404 });
  // Nothing changed since the copy the iPhone has (HTTP dates are whole seconds).
  const since = Date.parse(req.headers.get("if-modified-since") ?? "");
  if (!Number.isNaN(since) && Math.floor(data.customer.walletUpdatedAt.getTime() / 1000) * 1000 <= since) {
    return new Response(null, { status: 304, headers: { "last-modified": data.customer.walletUpdatedAt.toUTCString() } });
  }
  return new Response(new Uint8Array(await buildApplePass(data)), {
    headers: {
      "content-type": "application/vnd.apple.pkpass",
      "last-modified": data.customer.walletUpdatedAt.toUTCString(),
      "cache-control": "no-store",
    },
  });
}
