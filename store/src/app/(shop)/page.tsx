import Link from "next/link";
import { slugify } from "@/lib/money";
import { heroImage, logoFor } from "@/lib/storefront";
import { formatPrice } from "@/components/product-card";
import { fromPrices, listProducts, productTypes } from "@/server/catalog";
import { storeCurrency } from "@/server/config";
import { getSite } from "@/server/site";
import { ProductGrid } from "@/components/product-grid";

type Product = Awaited<ReturnType<typeof listProducts>>[number];

/** The cheapest product of a type matching `pattern`, for the "SHOP HOODIES from $65.50" buttons. */
function pickType(types: string[], pattern: RegExp) {
  return types.find((t) => pattern.test(t));
}

function lowest(products: Product[], type: string | undefined, prices: Map<string, number>) {
  if (!type) return undefined;
  const all = products.filter((p) => p.productType === type).map((p) => prices.get(p.id)).filter((n): n is number => n !== undefined);
  return all.length ? Math.min(...all) : undefined;
}

export default async function Home() {
  const site = await getSite();
  const [products, types] = await Promise.all([listProducts(site.brands), productTypes(site.brands)]);
  const prices = await fromPrices(products.map((p) => p.id));
  const currency = storeCurrency();
  const hero = heroImage();

  const hoodieType = pickType(types, /hoodie/i);
  const teeType = pickType(types, /t-?shirt|tee/i);
  const hoodieFrom = lowest(products, hoodieType, prices);
  const teeFrom = lowest(products, teeType, prices);
  const apparel = products.filter((p) => p.brand === "attire");
  const featured = (hoodieType ? apparel.filter((p) => p.productType === hoodieType) : apparel).slice(0, 8);
  const tiles = types
    .filter((t) => t !== "Wellness")
    .map((t) => ({ type: t, image: products.find((p) => p.productType === t && p.images[0])?.images[0] }))
    .filter((t) => t.image)
    .slice(0, 3);
  const hasWellness = site.brand === "attire" && products.some((p) => p.brand === "wellness");

  if (site.brand === "wellness") {
    return (
      <section className="mx-auto max-w-6xl px-4 py-14">
        <p className="text-xs font-semibold tracking-[0.3em] text-gold uppercase">WellnessGeeks</p>
        <h1 className="heading-neon mt-2 text-3xl md:text-5xl">Pure Himalayan shilajit</h1>
        <p className="mt-3 max-w-xl text-white/70">{site.tagline}</p>
        <div className="mt-10">
          <ProductGrid products={products} />
        </div>
      </section>
    );
  }

  return (
    <>
      {/* Hero */}
      <section className="relative overflow-hidden border-b border-[var(--shop-line)]">
        {hero ? (
          // eslint-disable-next-line @next/next/no-img-element -- hero photo from the brand's image host
          <img src={hero} alt="" className="h-[56vw] max-h-[640px] min-h-[360px] w-full object-cover" />
        ) : (
          <div className="relative h-[56vw] max-h-[640px] min-h-[360px] w-full bg-night-950">
            {/* Neon tubes either side, like the shop's photo. */}
            <div className="absolute inset-y-0 left-[18%] w-1.5 rounded-full bg-neon-sky shadow-[0_0_30px_8px_rgb(79_184_255/0.7)]" />
            <div className="absolute inset-y-0 right-[18%] w-1.5 rounded-full bg-neon-purple shadow-[0_0_30px_8px_rgb(155_124_246/0.7)]" />
            <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,rgb(60_80_200/0.35),transparent_60%)]" />
            {featured[0]?.images[0] && (
              <div className="absolute inset-x-0 bottom-0 mx-auto h-[82%] w-[min(60%,520px)] overflow-hidden rounded-t-3xl bg-gradient-to-b from-[#dfe6ff] to-[#9fd6ff] shadow-[0_0_60px_rgb(90_140_255/0.35)]">
                {/* eslint-disable-next-line @next/next/no-img-element -- product photo from the CDN */}
                <img src={featured[0].images[0]} alt="" className="h-full w-full object-cover" />
              </div>
            )}
          </div>
        )}
        <div className="absolute bottom-6 left-4 md:bottom-10 md:left-10">
          <Link href={hoodieType ? `/collections/${slugify(hoodieType)}` : "/collections/all"} className="btn-neon rounded-full px-6">
            Shop essentials <span aria-hidden="true">→</span>
          </Link>
        </div>
      </section>

      {/* Believe in God strip */}
      <section className="border-b border-[var(--shop-line)] bg-night-800/80">
        <div className="mx-auto flex max-w-[1400px] flex-col gap-5 px-4 py-6 md:px-10 xl:flex-row xl:items-center xl:justify-between">
          <div>
            <p className="text-xs font-semibold tracking-[0.3em] text-gold uppercase">Believe in God</p>
            <h1 className="font-display text-xl font-bold tracking-wide whitespace-nowrap text-white uppercase md:text-2xl">Faith-inspired streetwear</h1>
          </div>
          <div className="flex flex-wrap gap-3 xl:flex-nowrap">
            <Link href={hoodieType ? `/collections/${slugify(hoodieType)}` : "/collections/all"} className="btn-neon whitespace-nowrap">
              Shop hoodies {hoodieFrom !== undefined && <span className="text-xs font-semibold tracking-normal normal-case">from {formatPrice(hoodieFrom, currency)}</span>}
            </Link>
            <Link href={teeType ? `/collections/${slugify(teeType)}` : "/collections/all"} className="btn-outline-neon whitespace-nowrap">
              Shop tees {teeFrom !== undefined && <span className="text-xs font-semibold tracking-normal normal-case">from {formatPrice(teeFrom, currency)}</span>}
            </Link>
          </div>
          <ul className="flex flex-wrap gap-x-5 gap-y-1 text-sm text-white/70">
            <li>
              <span className="text-neon-sky">✦</span> Made to order
            </li>
            <li>
              <span className="text-neon-sky">✦</span> Ships Worldwide
            </li>
            <li>
              <span className="text-neon-sky">✦</span> 14-day returns
            </li>
          </ul>
        </div>
      </section>

      {/* Wear what you believe */}
      <section className="pt-16">
        <h2 className="heading-neon mx-auto max-w-6xl px-4 text-2xl md:text-3xl">Wear what you believe</h2>
        <div className="no-scrollbar mt-8 overflow-x-auto px-4">
          <div className="mx-auto w-max">
            <ProductGrid products={featured} layout="row" />
          </div>
        </div>
        <div className="mt-6 text-center">
          <Link href="/collections/all" className="btn-neon">
            View all
          </Link>
        </div>
      </section>

      {/* Collections */}
      {tiles.length > 0 && (
        <section className="mx-auto max-w-6xl px-4 pt-20">
          <h2 className="heading-neon text-3xl md:text-5xl">Collections</h2>
          <ul className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {tiles.map((t) => (
              <li key={t.type}>
                <Link href={`/collections/${slugify(t.type)}`} className="card-neon group block">
                  <div className="aspect-square overflow-hidden bg-gradient-to-b from-[#e6ecff] to-[#a9dcff]">
                    {/* eslint-disable-next-line @next/next/no-img-element -- CDN image */}
                    <img src={t.image} alt="" loading="lazy" className="h-full w-full object-cover transition duration-500 group-hover:scale-105" />
                  </div>
                  <div className="flex items-center justify-between px-5 py-4 font-display text-lg font-bold text-white">
                    {t.type} <span className="text-neon-sky transition group-hover:translate-x-1">→</span>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Our other business */}
      {hasWellness && (
        <section className="mx-auto max-w-6xl px-4 pt-20">
          <div className="panel-neon flex flex-col items-start gap-6 p-8 md:flex-row md:items-center md:justify-between md:p-10">
            <div className="flex flex-col items-start gap-4 sm:flex-row sm:items-center sm:gap-6">
              {/* eslint-disable-next-line @next/next/no-img-element -- logo */}
              <img src={logoFor("wellness")} alt="WellnessGeeks" className="logo-glow h-16 w-auto" />
              <div>
                <p className="text-xs font-semibold tracking-[0.3em] text-gold uppercase">Our other business</p>
                <h2 className="font-display text-2xl font-bold text-white">WellnessGeeks</h2>
                <p className="mt-1 max-w-md text-sm text-white/70">Wellness by the AttireGeeks family. Pure Himalayan Shilajit from GC Herbal.</p>
              </div>
            </div>
            <Link href={`/collections/all?brand=wellness`} className="btn-neon">
              Visit WellnessGeeks <span aria-hidden="true">→</span>
            </Link>
          </div>
        </section>
      )}
    </>
  );
}
