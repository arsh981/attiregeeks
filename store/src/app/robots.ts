import type { MetadataRoute } from "next";
import { getSite } from "@/server/site";

export const dynamic = "force-dynamic";

/** /robots.txt: shop pages open to search engines; admin, cart, checkout and accounts kept out. */
export default async function robots(): Promise<MetadataRoute.Robots> {
  const site = await getSite();
  return {
    rules: [{ userAgent: "*", allow: "/", disallow: ["/admin", "/api/", "/cart", "/orders/", "/account"] }],
    sitemap: `${site.origin}/sitemap.xml`,
  };
}
