import Link from "next/link";
import { findCollection } from "@/lib/collections";
import { HeroVideo } from "@/components/hero-video";
import { formatPrice } from "@/components/product-card";
import { colourPhotos, fromPrices, listProducts, newestFirst } from "@/server/catalog";
import { storeCurrency } from "@/server/config";
import { getSite } from "@/server/site";
import { WardrobeHero } from "@/components/wardrobe-hero";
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
  // The clothes on the rail. Products no longer sold are left out; a colour that's gone falls back to the first.
  const railProducts = theme.hero.style === "wardrobe" ? products.filter((p) => theme.hero.rail.some((r) => r.handle === p.handle)) : [];
  const photos = await colourPhotos(railProducts, railProducts.map((p) => p.id));
  const rail = theme.hero.rail.flatMap((r) => {
    const p = byHandle.get(r.handle);
    const colours = (p && photos.get(p.id)) || [];
    const c = colours.find((c) => c.colour === r.colour) ?? colours[0];
    return p && c ? [{ handle: p.handle, title: p.title, ...c }] : [];
  });
  const tiles = theme.collections.tiles
    .map((t) => ({ slug: t.slug, title: t.title || findCollection(t.slug)?.title || t.slug, image: t.image || inCollection(t.slug).find((p) => p.images[0])?.images[0] }))
    .filter((t) => t.image);

  if (site.brand === "wellness") {
    return (
      <section className="mx-auto shop-wide px-4 py-14">
        <p className="text-xs font-semibold tracking-[0.3em] text-bark">WellnessGeeks</p>
        <h1 className="shop-heading mt-2 text-3xl md:text-5xl">Pure Himalayan shilajit</h1>
        <p className="mt-3 max-w-xl text-mute">{site.tagline}</p>
        <div className="mt-10">
          <ProductGrid products={products} />
        </div>
      </section>
    );
  }

  // Without a photo yet (mockups still being made) a product isn't ready to show off.
  // Bot designs list their photos colour by colour, Black first, so every card would be black: show a
  // different colour on each card instead (back, label and close-up photos stay out of the rotation).
  const launches = (theme.launches.show ? await newestFirst(products.filter((p) => p.images.length)) : []).slice(0, 8).map((p, i) => {
    const colours = p.images.filter((u) => !/-(back|label|detail)[-_.]/i.test(u));
    if (colours.length < 2) return p;
    const first = colours[i % colours.length];
    return { ...p, images: [first, ...p.images.filter((u) => u !== first)] };
  });

  return (
    <>
      {theme.look.style === "night" ? (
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
          <section className="home-strip">
            <div className="mx-auto flex max-w-[1400px] flex-col gap-4 px-5 py-[22px] lg:flex-row lg:items-center lg:justify-between">
              <div>
                <p className="home-eyebrow">{strip.eyebrow}</p>
                <h1 className="shop-heading text-lg whitespace-nowrap md:text-xl">{strip.title}</h1>
              </div>
              <div className="flex flex-wrap gap-3 xl:flex-nowrap">
                <Link href={strip.primaryLink} className="btn-shop whitespace-nowrap" style={{ padding: "13px 20px", borderRadius: 6 }}>
                  {strip.primaryText} {primaryFrom !== undefined && <span className="text-xs font-semibold tracking-normal normal-case">from {formatPrice(primaryFrom, currency)}</span>}
                </Link>
                <Link href={strip.secondaryLink} className="btn-shop-outline whitespace-nowrap" style={{ padding: "13px 20px", borderRadius: 6 }}>
                  {strip.secondaryText} {secondaryFrom !== undefined && <span className="text-xs font-semibold tracking-normal normal-case">from {formatPrice(secondaryFrom, currency)}</span>}
                </Link>
              </div>
              <ul className="flex flex-wrap gap-x-5 gap-y-1 text-sm whitespace-nowrap text-[#8f9ad0]">
                {strip.points.map((point) => (
                  <li key={point}>
                    <span className="text-[#67d4ff]">✦</span> {point}
                  </li>
                ))}
              </ul>
            </div>
          </section>
        </>
      ) : (
        <>
          {theme.hero.style === "video" ? (
            <section className="relative mx-3 overflow-hidden rounded-[18px] md:mx-6">
              <HeroVideo desktop={theme.hero.desktopVideo} mobile={theme.hero.mobileVideo} poster={theme.hero.poster || undefined} label="AttireGeeks hero video" />
              <Link href={theme.hero.buttonLink} className="btn-shop absolute bottom-5 left-5 border-paper bg-paper text-bark hover:bg-white md:bottom-8 md:left-8">
                {theme.hero.buttonText}
              </Link>
            </section>
          ) : (
            rail.length > 0 && <WardrobeHero items={rail} />
          )}

          {/* Believe in God strip */}
          <section className="mx-auto flex shop-wide flex-col items-center px-4 pt-11 text-center md:pt-14">
            <p className="text-[15px] text-mute">{strip.eyebrow}</p>
            <h1 className="shop-heading mt-2 text-[clamp(2.4rem,5vw,4.25rem)]">{strip.title}</h1>
            <div className="mt-6 flex flex-wrap justify-center gap-3">
              <Link href={strip.primaryLink} className="btn-shop">
                {strip.primaryText} {primaryFrom !== undefined && <span className="text-[13px] font-normal opacity-80">from {formatPrice(primaryFrom, currency)}</span>}
              </Link>
              <Link href={strip.secondaryLink} className="btn-shop-outline">
                {strip.secondaryText} {secondaryFrom !== undefined && <span className="text-[13px] font-normal opacity-80">from {formatPrice(secondaryFrom, currency)}</span>}
              </Link>
            </div>
            <ul className="mt-6 flex flex-wrap justify-center gap-x-6 gap-y-1 text-sm text-mute">
              {strip.points.map((point) => (
                <li key={point}>{point}</li>
              ))}
            </ul>
          </section>
        </>
      )}

      {/* New launches */}
      {launches.length > 0 && (
        <section className="mx-auto shop-wide px-4 pt-20 md:pt-28">
          <h2 className="shop-heading text-3xl md:text-[2.75rem]">New Launches</h2>
          <div className="mt-8">
            <ProductGrid products={launches} />
          </div>
          <div className="mt-10 text-center">
            <Link href="/collections/all?sort=newest" className="btn-shop">
              See all new
            </Link>
          </div>
        </section>
      )}

      {/* Wear what you believe */}
      <section className="pt-20 md:pt-28">
        <h2 className="shop-heading mx-auto shop-wide px-4 text-3xl md:text-[2.75rem]">{theme.featured.title}</h2>
        <div className="mx-auto mt-8 shop-wide px-4">
          <ProductGrid products={featured} />
        </div>
        <div className="mt-10 text-center">
          <Link href={theme.featured.buttonLink} className="btn-shop">
            {theme.featured.buttonText}
          </Link>
        </div>
      </section>

      {/* Collections */}
      {tiles.length > 0 && (
        <section className="mx-auto shop-wide px-4 pt-20 md:pt-28">
          <h2 className="shop-heading text-3xl md:text-[2.75rem]">{theme.collections.title}</h2>
          <ul className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {tiles.map((t) => (
              <li key={t.slug}>
                <Link href={`/collections/${t.slug}`} className="collection-tile group block">
                  <div className="aspect-square overflow-hidden rounded-[18px] bg-tile">
                    {/* eslint-disable-next-line @next/next/no-img-element -- CDN image */}
                    <img src={t.image} alt="" loading="lazy" className="h-full w-full object-cover p-[6%] mix-blend-multiply transition duration-500 group-hover:scale-[1.03]" />
                  </div>
                  <div className="flex items-center justify-between px-0.5 pt-4 text-lg">
                    {t.title} <span className="text-bark transition group-hover:translate-x-1">→</span>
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
