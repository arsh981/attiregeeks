import { appleConfig, buildApplePass, getCardData, verifyCardToken } from "@/server/wallet";

/** "Add to Apple Wallet": downloads the customer's .pkpass card. */
export async function GET(req: Request, ctx: RouteContext<"/api/wallet/apple/card/[id]">) {
  const { id } = await ctx.params;
  const t = new URL(req.url).searchParams.get("t") ?? "";
  if (!verifyCardToken(id, t)) return new Response("This card link isn't valid.", { status: 404 });
  if (!appleConfig()) return new Response("Apple Wallet cards aren't set up yet.", { status: 503 });
  const data = await getCardData(id);
  if (!data) return new Response("Card not found.", { status: 404 });
  const pass = await buildApplePass(data);
  return new Response(new Uint8Array(pass), {
    headers: {
      "content-type": "application/vnd.apple.pkpass",
      "content-disposition": `attachment; filename="rewards-card.pkpass"`,
      "cache-control": "no-store",
    },
  });
}
