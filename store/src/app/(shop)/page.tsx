import Link from "next/link";
import { findCollection } from "@/lib/collections";
import { HeroVideo } from "@/components/hero-video";
import { formatPrice } from "@/components/product-card";
import { fromPrices, listProducts, newestFirst } from "@/server/catalog";
import { storeCurrency } from "@/server/config";
import { getSite } from "@/server/site";
import { ProductGrid } from "@/components/product-grid";
import { getTheme } from "@/server/theme";

type Product = Awaited<ReturnType<typeof listProducts>>[number];


export const metadata = { alternates: { canonical: "/" } };

export default async function Home() {
  const site = await getSite();
  const products = await listProducts(site.brands);
  const prices = await fromPrices(products.map((p) => p.id));
  const currency = storeCurrency();

  const theme = await getTheme();

  // Sections as on the old Shopify homepage; what's in them is set in /admin/theme.
  const byHandle = new Map(products.map((p) => [p.handle, p]));
  const inCollection = (slug: string) => (findCollection(slug)?.handles ?? []).map((h) => byHandle.get(h)).filter((p): p is Product => !!p);
  const collectionOf = (href: string) => href.match(/^\/collections\/([^/?#]+)/)?.[1];
  /** "from $X" for a button that links to a collection. */
  const fromPrice = (href: string) => {
    const slug = collectionOf(href);
    const list = slug === "all" ? products : slug ? inCollection(slug) : [];
    const all = list.map((p) => prices.get(p.id)).filter((n): n is number => n !== undefined);
    return all.length ? Math.min(...all) : undefined;
  };
  const strip = theme.strip;
  const primaryFrom = fromPrice(strip.primaryLink);
  const secondaryFrom = fromPrice(strip.secondaryLink);
  const picked = theme.featured.handles.map((h) => byHandle.get(h)).filter((p): p is Product => !!p);
  const featuredSlug = collectionOf(theme.featured.buttonLink);
  const featured = picked.length
    ? picked
    : (featuredSlug && featuredSlug !== "all" ? inCollection(featuredSlug) : products).slice(0, theme.featured.count);
  const tiles = theme.collections.tiles
    .map((t) => ({ slug: t.slug, title: t.title || findCollection(t.slug)?.title || t.slug, image: t.image || inCollection(t.slug).find((p) => p.images[0])?.images[0] }))
    .filter((t) => t.image);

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

  // Without a photo yet (mockups still being made) a product isn't ready to show off.
  // Bot designs list their photos colour by colour, Black first, so every card would be black: show a
  // different colour on each card instead (back, label and close-up photos stay out of the rotation).
  const launches = (await newestFirst(products.filter((p) => p.images.length))).slice(0, 8).map((p, i) => {
    const colours = p.images.filter((u) => !/-(back|label|detail)[-_.]/i.test(u));
    if (colours.length < 2) return p;
    const first = colours[i % colours.length];
    return { ...p, images: [first, ...p.images.filter((u) => u !== first)] };
  });

  return (
    <>
      {/* Hero */}
      <section className="home-hero relative overflow-hidden">
        <HeroVideo desktop={theme.hero.desktopVideo} mobile={theme.hero.mobileVideo} poster={theme.hero.poster || undefined} label="AttireGeeks hero video" />
        <div className="absolute bottom-6 left-4 md:bottom-10 md:left-10">
          <Link href={theme.hero.buttonLink} className="hero-pill">
            {theme.hero.buttonText} <span aria-hidden="true">→</span>
          </Link>
        </div>
      </section>

      {/* Believe in God strip */}
      <section className="home-strip border-b border-[var(--shop-line)]">
        <div className="mx-auto flex max-w-[1400px] flex-col gap-4 px-5 py-[22px] lg:flex-row lg:items-center lg:justify-between">
          <div>
            <p className="text-xs tracking-[0.2em] text-gold uppercase">{strip.eyebrow}</p>
            <h1 className="font-display text-lg font-extrabold tracking-wide whitespace-nowrap text-white uppercase md:text-xl">{strip.title}</h1>
          </div>
          <div className="flex flex-wrap gap-3 xl:flex-nowrap">
            <Link href={strip.primaryLink} className="btn-neon whitespace-nowrap" style={{ padding: "13px 20px", borderRadius: 6 }}>
              {strip.primaryText} {primaryFrom !== undefined && <span className="text-xs font-semibold tracking-normal normal-case">from {formatPrice(primaryFrom, currency)}</span>}
            </Link>
            <Link href={strip.secondaryLink} className="btn-outline-neon whitespace-nowrap" style={{ padding: "13px 20px", borderRadius: 6 }}>
              {strip.secondaryText} {secondaryFrom !== undefined && <span className="text-xs font-semibold tracking-normal normal-case">from {formatPrice(secondaryFrom, currency)}</span>}
            </Link>
          </div>
          <ul className="flex flex-wrap gap-x-5 gap-y-1 text-sm whitespace-nowrap text-[#8f9ad0]">
            {strip.points.map((point) => (
              <li key={point}>
                <span className="text-neon-sky">✦</span> {point}
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* New launches */}
      {launches.length > 0 && (
        <section className="mx-auto max-w-6xl px-4 pt-16">
          <h2 className="heading-neon text-2xl md:text-3xl">New Launches</h2>
          <div className="mt-8">
            <ProductGrid products={launches} />
          </div>
          <div className="mt-6 text-center">
            <Link href="/collections/all?sort=newest" className="btn-neon">
              See all new
            </Link>
          </div>
        </section>
      )}

      {/* Wear what you believe */}
      <section className="pt-16">
        <h2 className="heading-neon mx-auto max-w-6xl px-4 text-2xl md:text-3xl">{theme.featured.title}</h2>
        <div className="mx-auto mt-8 max-w-6xl px-4">
          <ProductGrid products={featured} />
        </div>
        <div className="mt-6 text-center">
          <Link href={theme.featured.buttonLink} className="btn-neon">
            {theme.featured.buttonText}
          </Link>
        </div>
      </section>

      {/* Collections */}
      {tiles.length > 0 && (
        <section className="mx-auto max-w-6xl px-4 pt-20">
          <h2 className="heading-neon text-3xl md:text-5xl">{theme.collections.title}</h2>
          <ul className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {tiles.map((t) => (
              <li key={t.slug}>
                <Link href={`/collections/${t.slug}`} className="card-neon group block">
                  <div className="aspect-square overflow-hidden bg-gradient-to-b from-[#e6ecff] to-[#a9dcff]">
                    {/* eslint-disable-next-line @next/next/no-img-element -- CDN image */}
                    <img src={t.image} alt="" loading="lazy" className="h-full w-full object-cover transition duration-500 group-hover:scale-105" />
                  </div>
                  <div className="flex items-center justify-between px-5 py-4 font-display text-lg font-bold text-white">
                    {t.title} <span className="text-neon-sky transition group-hover:translate-x-1">→</span>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

    </>
  );
}
