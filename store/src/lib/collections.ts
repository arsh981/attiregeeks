/**
 * The Shop menu and its collections, copied from attiregeeks.com (Dec 2026) so links and
 * groupings stay the same (Faith was added after). Their banners are in collection-banners.ts. Each collection lists product handles in the live site's order.
 * Products added later also show up under a group by their category (see collectionFor in the page).
 */
export type Collection = { slug: string; title: string; label: string; description?: string; type?: string; handles: string[] };
export type MenuGroup = { title: string; collections: Collection[] };

export const SHOP_MENU: MenuGroup[] = [
  {
    title: "Essentials",
    collections: [
      { slug: "men-t-shirts-attiregeeks", label: "T-Shirts", title: "Essential T-Shirts", description: "Our everyday Essentials: clean, comfortable tees featuring the AttireGeeks “Believe in God” logo. Each one is made to order just for you, designed in BC and shipped worldwide.", handles: ["attiregeeks-embroidered-tri-blend-t-shirt-some-call-me-crazy-edition", "embroidered-short-sleeve-t-shirt-tri-blend-fabric", "attiregeeks-embroidered-gym-edition-t-shirt", "attiregeeks-embroidered-heavyweight-t-shirt-1", "attiregeeks-embroidered-heavyweight-t-shirt", "mens-champion-x-attiregeeks-t-shirt"] },
      { slug: "polo-t-shirts", label: "Polo T-Shirts", title: "Polo T-Shirts", description: "Clean, smart polos with the AttireGeeks touch, easy to dress up or down. Each one is made to order just for you, designed in BC and shipped worldwide.", type: "Polo T-Shirts", handles: ["attiregeeks-mens-premium-polo-1", "attiregeeks-mens-premium-polo"] },
      { slug: "essential-hoodies", label: "Hoodies", title: "Essential Hoodies", description: "Our everyday Essentials: clean, comfortable hoodies featuring the AttireGeeks “Believe in God” logo. Each one is made to order just for you, designed in BC and shipped worldwide.", handles: ["attiregeeks-stay-weird-edition", "attiregeeks-original-never-stop-trying-edition", "attiregeeks-i-am-the-danger-edition", "attiregeeks-x-champion-tie-dye-hoodie", "attiregeeks-originals-hoodie", "attiregeeks-originals", "attiregeeks-all-over-print-hoodie"] },
      { slug: "men-buttoned-essentials-shirts", label: "Button-Up Shirts", title: "Button-Up Essentials Shirts", description: "Clean button-up shirts from our Essentials line, for when you want to look sharp. Each one is made to order just for you, designed in BC and shipped worldwide.", type: "Button-Up Shirts", handles: ["attiregeeks-button-shirt", "attiregeeks-premium-button-shirt"] },
      { slug: "men-s-sweatshirts-street-ready-comfort-attiregeeks", label: "Sweatshirts", title: "Sweatshirts", description: "Comfortable sweatshirts for cooler days and laid-back looks. Each one is made to order just for you, designed in BC and shipped worldwide.", type: "Sweatshirts", handles: ["attiregeeks-premium-sweatshirt"] },
      { slug: "cropped-graphic-hoodies-bold-comfy-unapologetically-you", label: "Cropped Hoodies", title: "Women’s Cropped Graphic Hoodies", description: "Women’s cropped hoodies with bold graphics, comfy and made to stand out. Each one is made to order just for you, designed in BC and shipped worldwide.", type: "Cropped Hoodies", handles: ["attiregeeks-romantic-blossom", "attiregeeks-original-stay-weird-edition", "attiregeeks-original-crop-hoodie"] },
      { slug: "faith", label: "Faith", title: "Faith", description: "Tees and hoodies for people who believe in God, with messages of faith, blessing and gratitude. Each one is made to order just for you, designed in BC and shipped worldwide.", handles: ["attiregeeks-originals", "blessed-t-shirt", "holy-spirit-hoodie", "holy-spirit-t-shirt", "attiregeeks-originals-hoodie", "attiregeeks-embroidered-heavyweight-t-shirt", "embroidered-short-sleeve-t-shirt-tri-blend-fabric", "attiregeeks-all-over-print-hoodie"] },
    ],
  },
  {
    title: "Graphic T-Shirts",
    collections: [
      { slug: "typography-t-shirts", label: "Assorted", title: "Assorted T-Shirts", description: "A mix of our favourite graphic tees, from faith to fun. Each one is made to order just for you, designed in BC and shipped worldwide.", handles: ["holy-spirit-t-shirt", "rose-t-shirt", "conquer-t-shirt", "statue-t-shirt"] },
      { slug: "motivational-t-shirts", label: "Motivational", title: "Motivational T-Shirts", description: "Tees with messages that push you forward, for the days you need a reminder to keep going. Each one is made to order just for you, designed in BC and shipped worldwide.", handles: ["never-stop-trying-t-shirt-attiregeeks", "push-your-limits-attiregeeks-1", "unlimited-t-shirt", "conquer-t-shirt", "blessed-t-shirt", "you-are-enough-black-print-t-shirt", "you-are-enough-t-shirt", "never-stop-trying-womens-relaxed-t-shirt"] },
      { slug: "love-t-shirts", label: "Love", title: "Love T-Shirts", description: "Tees for the people and the faith you love, with heartfelt designs that say it for you. Each one is made to order just for you, designed in BC and shipped worldwide.", handles: ["rose-t-shirt", "heart-t-shirt", "love-forever-t-shirt", "true-love-t-shirt", "blessed-t-shirt", "melting-t-shirt", "you-are-enough-black-print-t-shirt", "you-are-enough-t-shirt", "love-yourself-t-shirt", "black-heart-t-shirt", "heart-t-shirt-1", "all-you-need-is-love-t-shirt-1"] },
      { slug: "funny-t-shirts", label: "Funny", title: "Funny T-Shirts", description: "Tees with a sense of humour, made to start conversations and get a laugh. Each one is made to order just for you, designed in BC and shipped worldwide.", handles: ["attiregeeks-embroidered-tri-blend-t-shirt-some-call-me-crazy-edition", "stay-weird-t-shirt", "save-water-drink-beer-t-shirt", "all-eyes-on-me-t-shirt", "fe-male-t-shirt", "game-over-t-shirt", "on-off-t-shirt", "im-not-sleepy-t-shirt", "unisex-t-shirt", "melting-t-shirt", "adulting-attiregeeks-t-shirt"] },
      { slug: "gym-t-shirts", label: "Gym", title: "Gym T-Shirts", description: "Graphic tees made for training days and everything after. Each one is made to order just for you, designed in BC and shipped worldwide.", handles: ["push-your-limits-attiregeeks-1", "push-harder-t-shirt", "push-your-limits-t-shirt"] },
    ],
  },
  {
    title: "Graphic Hoodies",
    collections: [
      { slug: "typography-hoodies", label: "Assorted", title: "Assorted Hoodies", description: "A mix of our favourite graphic hoodies, from faith to fun. Each one is made to order just for you, designed in BC and shipped worldwide.", handles: ["urban-dreamscape-hoodie", "holy-spirit-hoodie", "statue-hoodie"] },
      { slug: "motivational-hoodies", label: "Motivational", title: "Motivational Hoodies", description: "Hoodies with messages that push you forward, for the days you need a reminder to keep going. Each one is made to order just for you, designed in BC and shipped worldwide.", handles: ["unlimited-hoodie", "conquer-hoodie", "push-your-limits-hoodie"] },
      { slug: "love-hoodies", label: "Love", title: "Love Hoodies", description: "Hoodies for the people and the faith you love, with heartfelt designs that say it for you. Each one is made to order just for you, designed in BC and shipped worldwide.", handles: ["rose-hoodie-attiregeeks", "love-yourself-hoodie-attiregeeks", "love-heart-hoodie-attiregeeks"] },
      { slug: "funny-hoodies", label: "Funny", title: "Funny Hoodies", description: "Hoodies with a sense of humour, made to start conversations and get a laugh. Each one is made to order just for you, designed in BC and shipped worldwide.", handles: ["stay-weird-hoodie", "easily-distracted-by-snails-hoodie"] },
      { slug: "gym-hoodies", label: "Gym", title: "Gym Hoodies", description: "Graphic hoodies for training days, warm-ups and the walk home. Each one is made to order just for you, designed in BC and shipped worldwide.", handles: ["push-your-limits-hoodie"] },
    ],
  },
  {
    title: "Accessories",
    collections: [{ slug: "accessories", label: "Accessories", title: "Accessories", description: "Small details, same message. AttireGeeks accessories carry our faith-inspired designs into your everyday. Each one is made to order just for you, designed in BC and shipped worldwide.", type: "Accessories", handles: ["attiregeeks-fanny-pack"] }],
  },
];

export const COLLECTIONS = SHOP_MENU.flatMap((g) => g.collections.map((c) => ({ ...c, group: g.title })));

/** A collection's products: newer ones first (they join by category, or by a tag naming the collection, like the design bot's), then its own list in order. */
export function productsIn<T extends { handle: string; productType: string; tags: string[] }>(c: Collection, products: T[]): T[] {
  const byHandle = new Map(products.map((p) => [p.handle, p]));
  const listed = c.handles.map((h) => byHandle.get(h)).filter((p) => !!p);
  const extra = products.filter((p) => !c.handles.includes(p.handle) && ((c.type && p.productType === c.type) || p.tags.includes(c.slug)));
  return [...extra, ...listed];
}

export function findCollection(slug: string) {
  return COLLECTIONS.find((c) => c.slug === slug) ?? null;
}
