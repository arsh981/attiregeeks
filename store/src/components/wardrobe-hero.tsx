import Link from "next/link";
import { Hanger, NECKS, railVars, type Neck } from "./hanger";
import { HeroRail } from "./hero-rail";
import { RailGarment } from "./rail-garment";

/**
 * Ready-made cut-outs (white background removed) for the rail's original picks, so the homepage shows them at once.
 * Any other pick is cut out in the browser. crop: the picture's left, top and width in the original photo (0 to 100).
 */
const READY: Record<string, { image: string; neck: Neck; crop: [number, number, number] }> = {
  "attiregeeks-originals-hoodie|Charcoal Melange": { image: "/media/hero/charcoal-hoodie.webp", neck: NECKS.raglanDown, crop: [14.4, 3.8, 71.5] },
  "attiregeeks-i-am-the-danger-edition|Burgundy": { image: "/media/hero/burgundy-hoodie.webp", neck: NECKS.raglanDown, crop: [14.4, 3.8, 71.5] },
  "attiregeeks-original-never-stop-trying-edition|Bottle green": { image: "/media/hero/green-hoodie.webp", neck: NECKS.raglanUp, crop: [13.6, 3.2, 72.7] },
  "attiregeeks-originals|White": { image: "/media/hero/white-hoodie.webp", neck: NECKS.raglanUp, crop: [13.6, 3.2, 72.7] },
  "attiregeeks-x-champion-tie-dye-hoodie|Navy": { image: "/media/hero/navy-tie-dye-hoodie.webp", neck: NECKS.champion, crop: [13.4, 3.2, 73.2] },
  "attiregeeks-stay-weird-edition|Black": { image: "/media/hero/black-hoodie.webp", neck: NECKS.raglanUp, crop: [13.6, 3.2, 72.7] },
  "heart-t-shirt-1|Sage": { image: "/media/hero/sage-tee.webp", neck: NECKS.staple, crop: [4.9, 2.8, 90.2] },
  "urban-dreamscape-hoodie|Bone": { image: "/media/hero/bone-hoodie.webp", neck: NECKS.hoodUp, crop: [11.9, 1.9, 75.9] },
  "black-heart-t-shirt|Heather Natural": { image: "/media/hero/natural-tee.webp", neck: NECKS.staple, crop: [4.9, 2.8, 90.2] },
  "push-your-limits-hoodie|Carbon Grey": { image: "/media/hero/grey-hoodie.webp", neck: NECKS.hoodUp, crop: [11.9, 1.9, 75.9] },
};

export type RailItem = { handle: string; title: string; colour: string; photo: string };

/**
 * Top of the homepage: clothes hanging on the wardrobe rail, like on the product pages. Slides sideways
 * by swipe, trackpad or the arrows, and each one opens its product. Picked in /admin/theme.
 */
export function WardrobeHero({ items }: { items: RailItem[] }) {
  return (
    <HeroRail>
      {items.map((item, i) => {
        const ready = READY[`${item.handle}|${item.colour}`];
        const rail = ready ? ready.neck.top - ready.neck.lift : 0;
        return (
          <li key={i}>
            <Link href={`/products/${item.handle}`} aria-label={item.title} draggable={false}>
              {ready ? (
                <span className="rail-garment" style={railVars(ready.crop, rail)}>
                  {/* eslint-disable-next-line @next/next/no-img-element -- small local pictures, already sized */}
                  <img src={ready.image} alt="" loading={i < 6 ? "eager" : "lazy"} fetchPriority={i < 4 ? "high" : "auto"} draggable={false} />
                  <Hanger rail={rail} x={ready.neck.x} neck={ready.neck} scale={ready.crop[2] / 76} />
                </span>
              ) : (
                <RailGarment photo={item.photo} />
              )}
            </Link>
          </li>
        );
      })}
    </HeroRail>
  );
}
