/**
 * The Shop menu and its collections, copied from attiregeeks.com (Dec 2026) so links and
 * groupings stay the same. Each collection lists product handles in the live site's order.
 * Products added later also show up under a group by their category (see collectionFor in the page).
 */
export type Collection = { slug: string; title: string; label: string; type?: string; handles: string[] };
export type MenuGroup = { title: string; collections: Collection[] };

export const SHOP_MENU: MenuGroup[] = [
  {
    title: "Essentials",
    collections: [
      { slug: "men-t-shirts-attiregeeks", label: "T-Shirts", title: "Essential T-Shirts", handles: ["attiregeeks-embroidered-tri-blend-t-shirt-some-call-me-crazy-edition", "embroidered-short-sleeve-t-shirt-tri-blend-fabric", "attiregeeks-embroidered-gym-edition-t-shirt", "attiregeeks-embroidered-heavyweight-t-shirt-1", "attiregeeks-embroidered-heavyweight-t-shirt", "mens-champion-x-attiregeeks-t-shirt"] },
      { slug: "polo-t-shirts", label: "Polo T-Shirts", title: "Polo T-Shirts", type: "Polo T-Shirts", handles: ["attiregeeks-mens-premium-polo-1", "attiregeeks-mens-premium-polo"] },
      { slug: "essential-hoodies", label: "Hoodies", title: "Essential Hoodies", handles: ["attiregeeks-stay-weird-edition", "attiregeeks-original-never-stop-trying-edition", "attiregeeks-i-am-the-danger-edition", "attiregeeks-x-champion-tie-dye-hoodie", "attiregeeks-originals-hoodie", "attiregeeks-originals", "attiregeeks-all-over-print-hoodie"] },
      { slug: "men-buttoned-essentials-shirts", label: "Button-Up Shirts", title: "Button-Up Shirts", type: "Button-Up Shirts", handles: ["attiregeeks-button-shirt", "attiregeeks-premium-button-shirt"] },
      { slug: "men-s-sweatshirts-street-ready-comfort-attiregeeks", label: "Sweatshirts", title: "Sweatshirts", type: "Sweatshirts", handles: ["attiregeeks-premium-sweatshirt"] },
      { slug: "cropped-graphic-hoodies-bold-comfy-unapologetically-you", label: "Cropped Hoodies", title: "Cropped Hoodies", type: "Cropped Hoodies", handles: ["attiregeeks-romantic-blossom", "attiregeeks-original-stay-weird-edition", "attiregeeks-original-crop-hoodie"] },
    ],
  },
  {
    title: "Graphic T-Shirts",
    collections: [
      { slug: "typography-t-shirts", label: "Assorted", title: "Graphic T-Shirts", handles: ["holy-spirit-t-shirt", "rose-t-shirt", "conquer-t-shirt", "statue-t-shirt"] },
      { slug: "motivational-t-shirts", label: "Motivational", title: "Motivational T-Shirts", handles: ["never-stop-trying-t-shirt-attiregeeks", "push-your-limits-attiregeeks-1", "unlimited-t-shirt", "conquer-t-shirt", "blessed-t-shirt", "you-are-enough-black-print-t-shirt", "you-are-enough-t-shirt", "never-stop-trying-womens-relaxed-t-shirt"] },
      { slug: "love-t-shirts", label: "Love", title: "Love T-Shirts", handles: ["rose-t-shirt", "heart-t-shirt", "love-forever-t-shirt", "true-love-t-shirt", "blessed-t-shirt", "melting-t-shirt", "you-are-enough-black-print-t-shirt", "you-are-enough-t-shirt", "love-yourself-t-shirt", "black-heart-t-shirt", "heart-t-shirt-1", "all-you-need-is-love-t-shirt-1"] },
      { slug: "funny-t-shirts", label: "Funny", title: "Funny T-Shirts", handles: ["attiregeeks-embroidered-tri-blend-t-shirt-some-call-me-crazy-edition", "stay-weird-t-shirt", "save-water-drink-beer-t-shirt", "all-eyes-on-me-t-shirt", "fe-male-t-shirt", "game-over-t-shirt", "on-off-t-shirt", "im-not-sleepy-t-shirt", "unisex-t-shirt", "melting-t-shirt", "adulting-attiregeeks-t-shirt"] },
      { slug: "gym-t-shirts", label: "Gym", title: "Gym T-Shirts", handles: ["push-your-limits-attiregeeks-1", "push-harder-t-shirt", "push-your-limits-t-shirt"] },
    ],
  },
  {
    title: "Graphic Hoodies",
    collections: [
      { slug: "typography-hoodies", label: "Assorted", title: "Graphic Hoodies", handles: ["urban-dreamscape-hoodie", "holy-spirit-hoodie", "statue-hoodie"] },
      { slug: "motivational-hoodies", label: "Motivational", title: "Motivational Hoodies", handles: ["unlimited-hoodie", "conquer-hoodie", "push-your-limits-hoodie"] },
      { slug: "love-hoodies", label: "Love", title: "Love Hoodies", handles: ["rose-hoodie-attiregeeks", "love-yourself-hoodie-attiregeeks", "love-heart-hoodie-attiregeeks"] },
      { slug: "funny-hoodies", label: "Funny", title: "Funny Hoodies", handles: ["stay-weird-hoodie", "easily-distracted-by-snails-hoodie"] },
      { slug: "gym-hoodies", label: "Gym", title: "Gym Hoodies", handles: ["push-your-limits-hoodie"] },
    ],
  },
  {
    title: "Accessories",
    collections: [{ slug: "accessories", label: "Accessories", title: "Accessories", type: "Accessories", handles: ["attiregeeks-fanny-pack"] }],
  },
];

export const COLLECTIONS = SHOP_MENU.flatMap((g) => g.collections.map((c) => ({ ...c, group: g.title })));

export function findCollection(slug: string) {
  return COLLECTIONS.find((c) => c.slug === slug) ?? null;
}
