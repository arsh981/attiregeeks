import Link from "next/link";
import { Hanger } from "./hanger";

/** Cut-out photos (white background removed) of products in calm colours, left to right on the rail. dip: how far the collar's middle is below the picture's top. */
const RAIL = [
  { handle: "attiregeeks-originals-hoodie", image: "/media/hero/charcoal-hoodie.webp", width: 705, dip: 0.001, wood: true },
  { handle: "heart-t-shirt-1", image: "/media/hero/sage-tee.webp", width: 861, dip: 0.033, wood: true },
  { handle: "urban-dreamscape-hoodie", image: "/media/hero/bone-hoodie.webp", width: 715, dip: 0.001, wood: false },
  { handle: "push-your-limits-hoodie", image: "/media/hero/grey-hoodie.webp", width: 715, dip: 0.001, wood: false },
  { handle: "black-heart-t-shirt", image: "/media/hero/natural-tee.webp", width: 861, dip: 0.033, wood: true },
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
          <li key={g.handle} style={{ "--dip": g.dip } as React.CSSProperties}>
            <Link href={title ? `/products/${g.handle}` : "/collections/all"} aria-label={title ?? "Shop all products"}>
              <Hanger wood={g.wood} />
              {/* eslint-disable-next-line @next/next/no-img-element -- small local pictures, already sized */}
              <img src={g.image} alt="" width={g.width} height={900} fetchPriority="high" />
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
