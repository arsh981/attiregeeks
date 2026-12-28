import Link from "next/link";
import { HeroRail } from "./hero-rail";
import { HungGarment } from "./hung-garment";

export type RailItem = { handle: string; title: string; colour: string; photo: string };

/**
 * Top of the homepage: clothes hanging on the wardrobe rail, like on the product pages. Slides sideways
 * by swipe, trackpad or the arrows, and each one opens its product. Phones get two rails, one above the
 * other (.home-rail in globals.css). Picked in /admin/theme.
 */
export function WardrobeHero({ items }: { items: RailItem[] }) {
  return (
    <HeroRail>
      {items.map((item, i) => (
        <li key={i}>
          <Link href={`/products/${item.handle}`} aria-label={item.title} draggable={false}>
            <HungGarment handle={item.handle} colour={item.colour} photo={item.photo} eager={i < 8} first={i < 4} />
          </Link>
        </li>
      ))}
    </HeroRail>
  );
}
