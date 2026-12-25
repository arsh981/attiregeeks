import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { findCollection, SHOP_MENU } from "@/lib/collections";
import { slugify } from "@/lib/money";
import { listProducts, newestFirst, priceRanges, productTypes } from "@/server/catalog";
import { getSite } from "@/server/site";
import { bannerFor, getTheme } from "@/server/theme";
import { CollectionBanner } from "@/components/collection-banner";
import { ProductGrid } from "@/components/product-grid";
import { AutoSubmitSelect } from "@/components/auto-submit-select";

const SORTS: [string, string][] = [
  ["featured", "Featured"],
  ["newest", "Newest first"],
  ["title-asc", "Alphabetically, A-Z"],
  ["title-desc", "Alphabetically, Z-A"],
  ["price-asc", "Price, low to high"],
  ["price-desc", "Price, high to low"],
];

function one(v: string | string[] | undefined) {
  return Array.isArray(v) ? v[0] : v;
}

export async function generateMetadata({ params }: PageProps<"/collections/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  const c = findCollection(slugify(decodeURIComponent(slug)));
  const title = c?.title ?? (slug === "all" ? "Products" : decodeURIComponent(slug).replace(/-/g, " "));
  const description = c?.description?.replace(/\s+/g, " ").trim().slice(0, 160);
  return { title, description, alternates: { canonical: `/collections/${slug}` }, openGraph: { title, description, url: `/collections/${slug}` } };
}

/** /collections/all, or one product type, e.g. /collections/hoodies. ?q= searches, ?sort= sorts. */
export default async function Collection({ params, searchParams }: PageProps<"/collections/[slug]">) {
  const { slug } = await params;
  const sp = await searchParams;
  const q = (one(sp.q) ?? "").trim().slice(0, 100);
  const sort = SORTS.some(([k]) => k === one(sp.sort)) ? one(sp.sort)! : "featured";
  const brandFilter = one(sp.brand);

  const site = await getSite();
  const types = await productTypes(site.brands);
  const wanted = slugify(decodeURIComponent(slug));
  const collection = findCollection(wanted);
  const type = slug === "all" || collection ? undefined : types.find((t) => slugify(t) === wanted);
  let products = await listProducts(site.brands, type);
  let heading = type ?? "Products";
  if (collection) {
    // The live site's collection in its order, with newer products of the same category in front.
    const byHandle = new Map(products.map((p) => [p.handle, p]));
    const listed = collection.handles.map((h) => byHandle.get(h)).filter((p) => !!p);
    // Newer products join by category, or by a tag naming the collection (the design bot tags its designs this way).
    const extra = products.filter((p) => !collection.handles.includes(p.handle) && ((collection.type && p.productType === collection.type) || p.tags.includes(collection.slug)));
    // New designs first, so they're seen straight away.
    products = [...extra, ...listed];
    heading = collection.title;
  } else if (slug !== "all" && !type) {
    // Old Shopify collections were often tag based (e.g. /collections/love-tees).
    products = products.filter((p) => p.tags.some((t) => slugify(t) === wanted));
    if (!products.length) redirect("/collections/all");
    heading = decodeURIComponent(slug).replace(/-/g, " ").replace(/^./, (c) => c.toUpperCase());
  }
  if (brandFilter === "wellness" || brandFilter === "attire") {
    products = products.filter((p) => p.brand === brandFilter);
    if (brandFilter === "wellness") heading = "WellnessGeeks";
  }
  if (q) {
    const words = q.toLowerCase().split(/\s+/);
    products = products.filter((p) => {
      const text = `${p.title} ${p.productType} ${p.tags.join(" ")}`.toLowerCase();
      return words.every((w) => text.includes(w));
    });
    heading = `Search: ${q}`;
  }
  if (sort === "newest") {
    products = await newestFirst(products);
  } else if (sort !== "featured") {
    const prices = await priceRanges(products.map((p) => p.id));
    const price = (id: string) => prices.get(id)?.min ?? Infinity;
    products = [...products].sort((a, b) => {
      if (sort === "title-asc") return a.title.localeCompare(b.title);
      if (sort === "title-desc") return b.title.localeCompare(a.title);
      if (sort === "price-asc") return price(a.id) - price(b.id);
      return price(b.id) - price(a.id);
    });
  }

  const banner = site.brand === "attire" && !q && !brandFilter ? bannerFor(await getTheme(), wanted) : null;

  return (
    <div className={`mx-auto shop-wide px-4 ${banner ? "pt-3 pb-12" : "py-12"}`}>
      {banner ? (
        <CollectionBanner title={collection ? heading : "All products"} banner={banner} products={products} />
      ) : (
        <>
          <h1 className="shop-heading text-4xl md:text-5xl">{heading}</h1>
          {collection?.description && <p className="mt-6 max-w-2xl text-lg leading-relaxed text-mute">{collection.description}</p>}
        </>
      )}
      <form action={collection ? `/collections/${collection.slug}` : type ? `/collections/${slugify(type)}` : "/collections/all"} className={`filter-bar ${banner ? "mt-6" : "mt-10"} flex flex-wrap items-center gap-x-8 gap-y-3 border-y border-line py-3`}>
        {q && <input type="hidden" name="q" value={q} />}
        {brandFilter && <input type="hidden" name="brand" value={brandFilter} />}
        {collection && (
          <div className="flex items-center gap-3">
            <span className="shop-label">{collection.group}:</span>
            <span className="flex flex-wrap gap-1.5">
              {(SHOP_MENU.find((g) => g.title === collection.group)?.collections ?? []).map((c) => (
                <Link
                  key={c.slug}
                  href={`/collections/${c.slug}`}
                  className={`rounded-full px-3 py-1 text-sm ${c.slug === collection.slug ? "bg-tile text-bark" : "text-mute hover:text-bark"}`}
                >
                  {c.label}
                </Link>
              ))}
            </span>
          </div>
        )}
        {!collection && types.length > 1 && (
          <div className="flex items-center gap-3">
            <span className="shop-label">Filter:</span>
            <TypeLinks types={types} current={type} />
          </div>
        )}
        <div className="ml-auto flex items-center gap-6">
          <AutoSubmitSelect name="sort" label="Sort by:" defaultValue={sort} options={SORTS} />
          <span className="text-sm font-medium text-mute">{products.length} products</span>
        </div>
      </form>
      <div className="mt-8">
        <ProductGrid products={products} />
      </div>
      {banner && collection?.description && <p className="mx-auto mt-16 max-w-2xl text-center leading-relaxed text-mute">{collection.description}</p>}
    </div>
  );
}

function TypeLinks({ types, current }: { types: string[]; current?: string }) {
  return (
    <span className="flex flex-wrap gap-1.5">
      <Link href="/collections/all" className={`rounded-full px-3 py-1 text-sm ${!current ? "bg-tile text-bark" : "text-mute hover:text-bark"}`}>
        All
      </Link>
      {types.map((t) => (
        <Link
          key={t}
          href={`/collections/${slugify(t)}`}
          className={`rounded-full px-3 py-1 text-sm ${t === current ? "bg-tile text-bark" : "text-mute hover:text-bark"}`}
        >
          {t}
        </Link>
      ))}
    </span>
  );
}
