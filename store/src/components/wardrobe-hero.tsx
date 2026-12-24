import Link from "next/link";
import { Hanger } from "./hanger";
import { HeroRail } from "./hero-rail";

/** Cut-out photos (white background removed) of essential hoodies and graphic pieces in calm colours, left to right on the rail. dip: how far the collar's middle is below the picture's top. */
const RAIL = [
  { handle: "attiregeeks-originals-hoodie", image: "/media/hero/charcoal-hoodie.webp", width: 700, dip: 0.003, wood: false },
  { handle: "heart-t-shirt-1", image: "/media/hero/sage-tee.webp", width: 861, dip: 0.033, wood: true },
  { handle: "attiregeeks-i-am-the-danger-edition", image: "/media/hero/burgundy-hoodie.webp", width: 700, dip: 0.003, wood: false },
  { handle: "urban-dreamscape-hoodie", image: "/media/hero/bone-hoodie.webp", width: 715, dip: 0.001, wood: false },
  { handle: "attiregeeks-original-never-stop-trying-edition", image: "/media/hero/green-hoodie.webp", width: 700, dip: 0.001, wood: false },
  { handle: "black-heart-t-shirt", image: "/media/hero/natural-tee.webp", width: 861, dip: 0.033, wood: true },
  { handle: "attiregeeks-x-champion-tie-dye-hoodie", image: "/media/hero/navy-tie-dye-hoodie.webp", width: 700, dip: 0.004, wood: false },
  { handle: "push-your-limits-hoodie", image: "/media/hero/grey-hoodie.webp", width: 715, dip: 0.001, wood: false },
  { handle: "attiregeeks-originals", image: "/media/hero/white-hoodie.webp", width: 700, dip: 0.001, wood: false },
  { handle: "attiregeeks-stay-weird-edition", image: "/media/hero/black-hoodie.webp", width: 700, dip: 0.001, wood: false },
];

/**
 * Top of the homepage: clothes hanging on the wardrobe rail, like on the product pages. Slides sideways
 * by swipe, trackpad or the arrows. Each one opens its product, or the whole shop if it is no longer sold.
 */
export function WardrobeHero({ titles }: { titles: Map<string, string> }) {
  return (
    <HeroRail>
      {RAIL.map((g, i) => {
        const title = titles.get(g.handle);
        return (
          <li key={g.handle} style={{ "--dip": g.dip } as React.CSSProperties}>
            <Link href={title ? `/products/${g.handle}` : "/collections/all"} aria-label={title ?? "Shop all products"} draggable={false}>
              <Hanger wood={g.wood} />
              {/* eslint-disable-next-line @next/next/no-img-element -- small local pictures, already sized */}
              <img src={g.image} alt="" width={g.width} height={900} loading={i < 6 ? "eager" : "lazy"} fetchPriority={i < 4 ? "high" : "auto"} draggable={false} />
            </Link>
          </li>
        );
      })}
    </HeroRail>
  );
}
