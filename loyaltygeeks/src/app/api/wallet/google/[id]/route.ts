import { getCardData, googleConfig, googleSaveUrl, markGoogleCardIssued, updateGoogleCard, verifyCardToken } from "@/server/wallet";

/** "Add to Google Wallet": sends the customer to Google's save page for their card. */
export async function GET(req: Request, ctx: RouteContext<"/api/wallet/google/[id]">) {
  const { id } = await ctx.params;
  const t = new URL(req.url).searchParams.get("t") ?? "";
  if (!verifyCardToken(id, t)) return new Response("This card link isn't valid.", { status: 404 });
  if (!googleConfig()) return new Response("Google Wallet cards aren't set up yet.", { status: 503 });
  const data = await getCardData(id);
  if (!data) return new Response("Card not found.", { status: 404 });
  // A card saved before keeps its old details until we update it.
  if (data.customer.googleWalletAt) await updateGoogleCard(data).catch(() => {});
  else await markGoogleCardIssued(id);
  return Response.redirect(googleSaveUrl(data), 303);
}
