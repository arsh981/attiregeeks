import { Hanger, NECKS, PLAIN_LIFT, railVars, type Neck } from "./hanger";
import { RailGarment } from "./rail-garment";

type Ready = { image: string; neck?: Neck; hang?: [number, number]; crop: [number, number, number] };

/**
 * Ready-made cut-outs (white background removed) for the homepage rail's original picks and the collection banners, so they show at once.
 * Any other pick is cut out in the browser. crop: the picture's left, top and width in the original photo (0 to 100).
 * hang: where the hook meets a garment that has no marked neck (across, down).
 */
const READY: Record<string, Ready> = {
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
  "attiregeeks-embroidered-heavyweight-t-shirt-1|Khaki": { image: "/media/banners/embroidered-heavyweight-t-shirt-1-khaki.webp", neck: NECKS.garmentDyed, crop: [3.2, 7.5, 93.7] },
  "embroidered-short-sleeve-t-shirt-tri-blend-fabric|Emerald Triblend": { image: "/media/banners/embroidered-short-sleeve-t-shirt-tri-blend-fabric-emerald-triblend.webp", neck: NECKS.triblend, crop: [2.6, 2.5, 95.5] },
  "attiregeeks-embroidered-heavyweight-t-shirt|True Navy": { image: "/media/banners/embroidered-heavyweight-t-shirt-true-navy.webp", neck: NECKS.garmentDyed, crop: [3.2, 7.5, 93.8] },
  "attiregeeks-premium-sweatshirt|Vintage Black": { image: "/media/banners/premium-sweatshirt-vintage-black.webp", hang: [30.3, 2.6], crop: [3.2, 2.6, 94.1] },
  "attiregeeks-premium-sweatshirt|Latte": { image: "/media/banners/premium-sweatshirt-latte.webp", hang: [30.3, 2.6], crop: [3.2, 2.6, 94.1] },
  "attiregeeks-premium-sweatshirt|Forest Green": { image: "/media/banners/premium-sweatshirt-forest-green.webp", hang: [30.3, 2.6], crop: [3.2, 2.6, 94.1] },
  "attiregeeks-romantic-blossom|Military Green": { image: "/media/banners/romantic-blossom-military-green.webp", neck: NECKS.cropped, crop: [0.4, 13.8, 96.8] },
  "attiregeeks-original-crop-hoodie|Storm": { image: "/media/banners/original-crop-hoodie-storm.webp", neck: NECKS.cropped, crop: [0.7, 13.5, 98.8] },
  "attiregeeks-original-stay-weird-edition|Black": { image: "/media/banners/original-stay-weird-edition-black.webp", neck: NECKS.cropped, crop: [0.7, 13.5, 98.8] },
  "attiregeeks-premium-button-shirt|Black": { image: "/media/banners/button-shirt-black.webp", hang: [50, 7.1], crop: [2.2, 5.8, 95.2] },
  "attiregeeks-button-shirt|White": { image: "/media/banners/button-shirt-white.webp", hang: [50, 5.9], crop: [2.2, 5.8, 95.2] },
  "blessed-t-shirt|Oxblood Black": { image: "/media/banners/blessed-t-shirt-oxblood-black.webp", neck: NECKS.staple, crop: [4.9, 2.8, 90.2] },
  "holy-spirit-hoodie|Dusty Rose": { image: "/media/banners/holy-spirit-hoodie-dusty-rose.webp", neck: NECKS.hoodUp, crop: [11.9, 1.9, 75.9] },
  "holy-spirit-hoodie|Navy Blazer": { image: "/media/banners/holy-spirit-hoodie-navy-blazer.webp", neck: NECKS.hoodUp, crop: [11.9, 1.9, 75.9] },
  "statue-t-shirt|Heather Autumn": { image: "/media/banners/statue-t-shirt-heather-autumn.webp", neck: NECKS.staple, crop: [4.9, 2.8, 90.3] },
  "rose-t-shirt|Maroon": { image: "/media/banners/rose-t-shirt-maroon.webp", neck: NECKS.staple, crop: [4.9, 2.8, 90.2] },
  "conquer-t-shirt|Black": { image: "/media/banners/conquer-t-shirt-black.webp", neck: NECKS.staple, crop: [4.9, 2.8, 90.2] },
  "push-your-limits-attiregeeks-1|Natural / Black": { image: "/media/banners/push-your-limits-1-natural-black.webp", neck: NECKS.ringer, crop: [6.8, 3.3, 86.3] },
  "unlimited-t-shirt|Maroon": { image: "/media/banners/unlimited-t-shirt-maroon.webp", neck: NECKS.staple, crop: [4.9, 2.8, 90.2] },
  "you-are-enough-t-shirt|Heather Emerald": { image: "/media/banners/you-are-enough-t-shirt-heather-emerald.webp", neck: NECKS.staple, crop: [4.9, 2.8, 90.2] },
  "black-heart-t-shirt|Toast": { image: "/media/banners/black-heart-t-shirt-toast.webp", neck: NECKS.staple, crop: [4.8, 2.8, 90.4] },
  "all-you-need-is-love-t-shirt-1|Heather Midnight Navy": { image: "/media/banners/all-you-need-is-love-t-shirt-1-heather-midnight-navy.webp", neck: NECKS.staple, crop: [4.9, 2.8, 90.2] },
  "stay-weird-t-shirt|Black": { image: "/media/banners/stay-weird-t-shirt-black.webp", neck: NECKS.staple, crop: [4.9, 2.8, 90.2] },
  "unisex-t-shirt|Maroon": { image: "/media/banners/unisex-t-shirt-maroon.webp", neck: NECKS.staple, crop: [4.9, 2.8, 90.2] },
  "game-over-t-shirt|Heather Midnight Navy": { image: "/media/banners/game-over-t-shirt-heather-midnight-navy.webp", neck: NECKS.staple, crop: [4.9, 2.8, 90.2] },
  "push-harder-t-shirt|Brown": { image: "/media/banners/push-harder-t-shirt-brown.webp", neck: NECKS.staple, crop: [4.9, 2.8, 90.2] },
  "push-your-limits-t-shirt|Heather Dust": { image: "/media/banners/push-your-limits-t-shirt-heather-dust.webp", neck: NECKS.staple, crop: [4.9, 2.8, 90.2] },
  "push-your-limits-attiregeeks-1|Heather Gray / Black": { image: "/media/banners/push-your-limits-1-heather-gray-black.webp", neck: NECKS.ringer, crop: [6.8, 3.3, 86.3] },
  "statue-hoodie|Forest Green": { image: "/media/banners/statue-hoodie-forest-green.webp", neck: NECKS.hoodUp, crop: [11.9, 1.8, 75.9] },
  "unlimited-hoodie|Military Green": { image: "/media/banners/unlimited-hoodie-military-green.webp", neck: NECKS.hoodUp, crop: [11.9, 1.9, 75.9] },
  "conquer-hoodie|Navy Blazer": { image: "/media/banners/conquer-hoodie-navy-blazer.webp", neck: NECKS.hoodUp, crop: [11.9, 1.9, 75.9] },
  "push-your-limits-hoodie|Vintage Black": { image: "/media/banners/push-your-limits-hoodie-vintage-black.webp", neck: NECKS.hoodUp, crop: [11.9, 1.9, 75.8] },
  "push-your-limits-hoodie|Maroon": { image: "/media/banners/push-your-limits-hoodie-maroon.webp", neck: NECKS.hoodUp, crop: [11.9, 1.9, 75.9] },
  "rose-hoodie-attiregeeks|Bone": { image: "/media/banners/rose-hoodie-bone.webp", neck: NECKS.hoodUp, crop: [11.9, 1.8, 75.9] },
  "love-heart-hoodie-attiregeeks|Maroon": { image: "/media/banners/love-heart-hoodie-maroon.webp", neck: NECKS.hoodUp, crop: [11.9, 1.9, 75.9] },
  "love-yourself-hoodie-attiregeeks|Black": { image: "/media/banners/love-yourself-hoodie-black.webp", neck: NECKS.hoodUp, crop: [11.9, 1.9, 75.8] },
  "stay-weird-hoodie|Forest Green": { image: "/media/banners/stay-weird-hoodie-forest-green.webp", neck: NECKS.hoodUp, crop: [11.9, 1.9, 75.9] },
  "stay-weird-hoodie|Carbon Grey": { image: "/media/banners/stay-weird-hoodie-carbon-grey.webp", neck: NECKS.hoodUp, crop: [11.9, 1.9, 75.8] },
  "easily-distracted-by-snails-hoodie|Military Green": { image: "/media/banners/easily-distracted-by-snails-hoodie-military-green.webp", neck: NECKS.hoodUp, crop: [11.9, 1.9, 75.9] },
};

export const hasCutout = (handle: string, colour: string) => `${handle}|${colour}` in READY;

/** One garment on its hanger, for a rail (.hero-rail in globals.css). photo is only used when there is no ready-made cut-out. */
export function HungGarment({ handle, colour, photo, eager, first }: { handle: string; colour: string; photo?: string; eager?: boolean; first?: boolean }) {
  const ready = READY[`${handle}|${colour}`];
  if (!ready) return photo ? <RailGarment photo={photo} /> : null;
  const { neck, hang = [50, 0], crop } = ready;
  const rail = neck ? neck.top - neck.lift : hang[1] - PLAIN_LIFT;
  const hanger = <Hanger rail={rail} x={neck?.x ?? hang[0]} neck={neck} scale={crop[2] / 76} />;
  return (
    <span className="rail-garment" style={railVars(crop, rail)}>
      {!neck && hanger}
      {/* eslint-disable-next-line @next/next/no-img-element -- small local pictures, already sized */}
      <img src={ready.image} alt="" loading={eager ? "eager" : "lazy"} fetchPriority={first ? "high" : "auto"} draggable={false} />
      {neck && hanger}
    </span>
  );
}
