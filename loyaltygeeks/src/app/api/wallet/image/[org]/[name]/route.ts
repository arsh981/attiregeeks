import { getCardImageFiles, isCardImageName, STORE_LOGO } from "@/server/card-design";
import { isUuid } from "@/server/wallet";

/** A business's uploaded card image (logo, banner). Public: Google Wallet loads these by URL. */
export async function GET(_req: Request, ctx: RouteContext<"/api/wallet/image/[org]/[name]">) {
  const { org, name } = await ctx.params;
  if (!isUuid(org) || !(isCardImageName(name) || name === STORE_LOGO.name)) return new Response(null, { status: 404 });
  const file = (await getCardImageFiles(org, [name]))[name];
  if (!file) return new Response(null, { status: 404 });
  return new Response(new Uint8Array(file), {
    // URLs carry ?v=<last change>, so a new upload gets a new URL.
    headers: { "content-type": "image/png", "cache-control": "public, max-age=86400" },
  });
}
