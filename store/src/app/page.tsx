import Link from "next/link";
import { slugify } from "@/lib/money";
import { listProducts, productTypes } from "@/server/catalog";
import { getSite } from "@/server/site";
import { ProductGrid } from "@/components/product-grid";

export default async function Home() {
  const site = await getSite();
  const [products, types] = await Promise.all([listProducts(site.brands), productTypes(site.brands)]);
  return (
    <>
      <section className="bg-ink text-white">
        <div className="mx-auto max-w-6xl px-4 py-20 md:py-28">
          <p className="text-sm uppercase tracking-[0.25em] text-accent-400">{site.name}</p>
          <h1 className="mt-3 max-w-2xl text-4xl font-black leading-tight md:text-6xl">
            {site.brand === "attire" ? "Wear what you believe." : "Pure, tested shilajit."}
          </h1>
          <p className="mt-4 max-w-xl text-neutral-300">{site.tagline}</p>
          <Link href="/collections/all" className="mt-8 inline-block rounded-full bg-white px-6 py-3 text-sm font-semibold text-ink hover:bg-accent-100">
            Shop now
          </Link>
        </div>
      </section>
      {types.length > 1 && (
        <div className="mx-auto max-w-6xl px-4 pt-8">
          <div className="flex flex-wrap gap-2">
            {types.map((t) => (
              <Link key={t} href={`/collections/${slugify(t)}`} className="rounded-full border border-black/10 px-4 py-1.5 text-sm hover:border-ink">
                {t}
              </Link>
            ))}
          </div>
        </div>
      )}
      <section className="mx-auto max-w-6xl px-4 py-10">
        <ProductGrid products={products.slice(0, 24)} />
        {products.length > 24 && (
          <div className="mt-10 text-center">
            <Link href="/collections/all" className="rounded-full border border-ink px-6 py-3 text-sm font-semibold hover:bg-ink hover:text-white">
              See all {products.length} products
            </Link>
          </div>
        )}
      </section>
    </>
  );
}
