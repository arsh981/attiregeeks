import { getSite } from "@/server/site";
import { getTheme } from "@/server/theme";
import { iconsFor } from "@/lib/storefront";

/** Browsers and search engines also ask for /favicon.ico directly: send them to the current icon. */
export async function GET() {
  const { brand } = await getSite();
  const { favicon } = (await getTheme()).brand;
  const custom = brand === "attire" && favicon;
  return new Response(null, {
    status: 307,
    headers: { location: custom ? iconsFor(favicon, "").icon : "/media/brand/favicon.ico", "cache-control": "public, max-age=300" },
  });
}
