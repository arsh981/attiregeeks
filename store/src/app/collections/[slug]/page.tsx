import Link from "next/link";
import { redirect } from "next/navigation";
import { slugify } from "@/lib/money";
import { listProducts, productTypes } from "@/server/catalog";
import { getSite } from "@/server/site";
import { ProductGrid } from "@/components/product-grid";

/** /collections/all, or one product type, e.g. /collections/hoodies. */
export default async function Collection({ params }: PageProps<"/collections/[slug]">) {
  const { slug } = await params;
  const site = await getSite();
  const types = await productTypes(site.brands);
  const wanted = slugify(decodeURIComponent(slug));
  const type = slug === "all" ? undefined : types.find((t) => slugify(t) === wanted);
  let products = await listProducts(site.brands, type);
  let heading = type ?? "All products";
  if (slug !== "all" && !type) {
    // Old Shopify collections were often tag based (e.g. /collections/love-tees).
    products = products.filter((p) => p.tags.some((t) => slugify(t) === wanted));
    if (!products.length) redirect("/collections/all");
    heading = decodeURIComponent(slug).replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
  }
  return (
    <div className="mx-auto max-w-6xl px-4 py-10">
      <h1 className="text-3xl font-black">{heading}</h1>
      {types.length > 1 && (
        <div className="mt-4 flex flex-wrap gap-2">
          <Link href="/collections/all" className={`rounded-full border px-4 py-1.5 text-sm ${!type ? "border-ink bg-ink text-white" : "border-black/10"}`}>
            All
          </Link>
          {types.map((t) => (
            <Link
              key={t}
              href={`/collections/${slugify(t)}`}
              className={`rounded-full border px-4 py-1.5 text-sm ${t === type ? "border-ink bg-ink text-white" : "border-black/10"}`}
            >
              {t}
            </Link>
          ))}
        </div>
      )}
      <div className="mt-8">
        <ProductGrid products={products} />
      </div>
    </div>
  );
}
