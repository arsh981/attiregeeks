import { MENU_PHOTO_SIZES, type MenuPhotoSize } from "@/lib/menu-photo";
import { getMenuPhoto } from "@/server/menu-photos";
import { isUuid } from "@/server/wallet";

/** A menu item's photo. Public: customers see it on the ordering page. */
export async function GET(_req: Request, ctx: RouteContext<"/api/menu-photo/[item]/[size]">) {
  const { item, size } = await ctx.params;
  const photo = isUuid(item) && Object.hasOwn(MENU_PHOTO_SIZES, size) ? await getMenuPhoto(item, size as MenuPhotoSize) : null;
  if (!photo) return new Response(null, { status: 404 });
  return new Response(new Uint8Array(photo), {
    // URLs carry ?v=<last change>, so a new photo gets a new URL.
    headers: { "content-type": "image/jpeg", "cache-control": "public, max-age=31536000, immutable", "x-content-type-options": "nosniff" },
  });
}
