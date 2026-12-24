import Link from "next/link";
import { Hanger, NECKS } from "./hanger";
import { HeroRail } from "./hero-rail";

/** Cut-out photos (white background removed) in calm colours, left to right: the Essentials hoodies first, then graphic pieces on the rail. crop: the picture's left, top and width in the original photo (0 to 100), to place the hanger. */
const RAIL = [
  { handle: "attiregeeks-originals-hoodie", image: "/media/hero/charcoal-hoodie.webp", width: 700, neck: NECKS.raglanDown, crop: [14.4, 3.8, 71.5] },
  { handle: "attiregeeks-i-am-the-danger-edition", image: "/media/hero/burgundy-hoodie.webp", width: 700, neck: NECKS.raglanDown, crop: [14.4, 3.8, 71.5] },
  { handle: "attiregeeks-original-never-stop-trying-edition", image: "/media/hero/green-hoodie.webp", width: 700, neck: NECKS.raglanUp, crop: [13.6, 3.2, 72.7] },
  { handle: "attiregeeks-originals", image: "/media/hero/white-hoodie.webp", width: 700, neck: NECKS.raglanUp, crop: [13.6, 3.2, 72.7] },
  { handle: "attiregeeks-x-champion-tie-dye-hoodie", image: "/media/hero/navy-tie-dye-hoodie.webp", width: 700, neck: NECKS.champion, crop: [13.4, 3.2, 73.2] },
  { handle: "attiregeeks-stay-weird-edition", image: "/media/hero/black-hoodie.webp", width: 700, neck: NECKS.raglanUp, crop: [13.6, 3.2, 72.7] },
  { handle: "heart-t-shirt-1", image: "/media/hero/sage-tee.webp", width: 861, neck: NECKS.staple, crop: [4.9, 2.8, 90.2] },
  { handle: "urban-dreamscape-hoodie", image: "/media/hero/bone-hoodie.webp", width: 715, neck: NECKS.hoodUp, crop: [11.9, 1.9, 75.9] },
  { handle: "black-heart-t-shirt", image: "/media/hero/natural-tee.webp", width: 861, neck: NECKS.staple, crop: [4.9, 2.8, 90.2] },
  { handle: "push-your-limits-hoodie", image: "/media/hero/grey-hoodie.webp", width: 715, neck: NECKS.hoodUp, crop: [11.9, 1.9, 75.9] },
];

/**
 * Top of the homepage: clothes hanging on the wardrobe rail, like on the product pages. Slides sideways
 * by swipe, trackpad or the arrows. Each one opens its product, or the whole shop if it is no longer sold.
 */
export function WardrobeHero({ titles }: { titles: Map<string, string> }) {
  return (
    <HeroRail>
      {RAIL.map((g, i) => {
        const [left, top, width] = g.crop;
        const rail = g.neck.top - g.neck.lift;
        const title = titles.get(g.handle);
        return (
          <li key={g.handle} style={{ "--k": 100 / width, "--drop": (top - rail) / width, "--left": left / width, "--top": top / width } as React.CSSProperties}>
            <Link href={title ? `/products/${g.handle}` : "/collections/all"} aria-label={title ?? "Shop all products"} draggable={false}>
              {/* eslint-disable-next-line @next/next/no-img-element -- small local pictures, already sized */}
              <img src={g.image} alt="" width={g.width} height={900} loading={i < 6 ? "eager" : "lazy"} fetchPriority={i < 4 ? "high" : "auto"} draggable={false} />
              <Hanger rail={rail} x={g.neck.x} neck={g.neck} scale={width / 76} />
            </Link>
          </li>
        );
      })}
    </HeroRail>
  );
}
