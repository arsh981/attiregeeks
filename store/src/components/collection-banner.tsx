import Link from "next/link";
import type { CollectionBanner as Banner } from "@/lib/collection-banners";
import { HungGarment } from "./hung-garment";

/** The top of a collection page: its name and short line, next to its clothes on the rail or a picture. */
export function CollectionBanner({ title, banner, products }: { title: string; banner: Banner; products: { handle: string; title: string }[] }) {
  // Clothes no longer sold are left out.
  const rail = banner.image ? [] : (banner.rail ?? []).flatMap(([handle, colour]) => {
    const p = products.find((p) => p.handle === handle);
    return p ? [{ handle, colour, title: p.title }] : [];
  });
  return (
    <section className="collection-banner" data-tone={banner.tone}>
      <div className="collection-banner-text">
        <h1 className="shop-heading">{title}</h1>
        <p className="mt-3 max-w-md text-lg leading-relaxed md:mt-4">{banner.line}</p>
      </div>
      {banner.image && (
        // eslint-disable-next-line @next/next/no-img-element -- local picture or the owner's upload
        <img src={banner.image} alt="" fetchPriority="high" className="collection-banner-photo" />
      )}
      {rail.length > 0 && (
        <div className="hero-rail">
          <ul aria-label="From this collection">
            {rail.map((r) => (
              <li key={`${r.handle}|${r.colour}`}>
                <Link href={`/products/${r.handle}`} aria-label={r.title}>
                  <HungGarment handle={r.handle} colour={r.colour} eager first />
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
