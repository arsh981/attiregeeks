import Link from "next/link";

/** Cut-out photos (white background removed) of products in calm colours, left to right on the rail. */
const RAIL = [
  { handle: "attiregeeks-originals-hoodie", image: "/media/hero/charcoal-hoodie.webp", width: 705 },
  { handle: "heart-t-shirt-1", image: "/media/hero/sage-tee.webp", width: 861 },
  { handle: "urban-dreamscape-hoodie", image: "/media/hero/bone-hoodie.webp", width: 715 },
  { handle: "push-your-limits-hoodie", image: "/media/hero/grey-hoodie.webp", width: 715 },
  { handle: "black-heart-t-shirt", image: "/media/hero/natural-tee.webp", width: 861 },
];

/**
 * Top of the homepage: clothes hanging on the wardrobe rail, like on the product pages. Each one opens
 * its product, or the whole shop if that product is no longer sold. On phones only the middle three show.
 */
export function WardrobeHero({ titles }: { titles: Map<string, string> }) {
  return (
    <ul className="hero-rail" aria-label="From the wardrobe">
      {RAIL.map((g) => {
        const title = titles.get(g.handle);
        return (
          <li key={g.handle}>
            <Link href={title ? `/products/${g.handle}` : "/collections/all"} aria-label={title ?? "Shop all products"}>
              <svg viewBox="0 0 100 60" fill="none" stroke="currentColor" strokeWidth="3" aria-hidden="true">
                <path d="M50 22V15c0-2.6 2.3-3.4 4.3-4.8A6 6 0 1 0 44.6 5" strokeLinecap="round" />
                <path d="M50 22 5 52h90Z" strokeLinejoin="round" />
              </svg>
              {/* eslint-disable-next-line @next/next/no-img-element -- small local pictures, already sized */}
              <img src={g.image} alt="" width={g.width} height={900} fetchPriority="high" />
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
