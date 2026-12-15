import type { MetadataRoute } from "next";
import { db, schema } from "@/db";
import { COLLECTIONS } from "@/lib/collections";
import { listProducts } from "@/server/catalog";
import { getSite } from "@/server/site";

export const dynamic = "force-dynamic";

/** /sitemap.xml for Google: home, collections, every visible product and every content page, on the same URLs Shopify used. */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const site = await getSite();
  const url = (p: string) => `${site.origin}${p}`;
  const [products, pages] = await Promise.all([
    listProducts(site.brands),
    db.select({ slug: schema.pages.slug, updatedAt: schema.pages.updatedAt }).from(schema.pages),
  ]);
  const collections = site.brand === "attire" ? COLLECTIONS.map((c) => c.slug) : [];
  return [
    { url: url("/"), changeFrequency: "daily", priority: 1 },
    { url: url("/collections/all"), changeFrequency: "daily", priority: 0.8 },
    ...collections.map((slug) => ({ url: url(`/collections/${slug}`), changeFrequency: "weekly" as const, priority: 0.7 })),
    ...products.map((p) => ({
      url: url(`/products/${p.handle}`),
      lastModified: p.updatedAt ?? undefined,
      changeFrequency: "weekly" as const,
      priority: 0.8,
      ...(p.images[0] ? { images: [p.images[0].startsWith("/") ? url(p.images[0]) : p.images[0]] } : {}),
    })),
    ...pages.map((p) => ({ url: url(`/pages/${p.slug}`), lastModified: p.updatedAt, changeFrequency: "monthly" as const, priority: 0.4 })),
  ];
}
