/**
 * The banner on top of each collection page: a short line, and either clothes from the collection on the
 * wardrobe rail or a photo. The owner can change the line, pick the products and add a photo in /admin/theme.
 * No faces in the original photos (Arsh, Dec 2026).
 */
export type CollectionBanner = {
  line: string;
  /** The banner's colour, set in globals.css (.collection-banner). */
  tone?: "gold" | "clay" | "rose" | "sage" | "slate";
  /** [product handle, colour], up to MAX_ON_BANNER. Each needs a ready-made cut-out in hung-garment.tsx. */
  rail?: [string, string][];
  /** For products that aren't photographed on their own, one photo instead of clothes on the rail. */
  image?: string;
  /** With image: the photo for each "product handle|colour" the owner can pick. Others use the product's own photo. */
  photos?: Record<string, string>;
};

export const MAX_ON_BANNER = 3;

/** Faith copy stays neutral for every religion: "God", no names or scripture of one faith. */
export const COLLECTION_BANNERS: Record<string, CollectionBanner> = {
  all: {
    line: "Wear what you believe. Every piece is made just for you when you order it.",
    rail: [["attiregeeks-originals-hoodie", "Charcoal Melange"], ["heart-t-shirt-1", "Sage"], ["urban-dreamscape-hoodie", "Bone"]],
  },
  "men-t-shirts-attiregeeks": {
    line: "Everyday tees with a small reminder: Believe in God.",
    rail: [["attiregeeks-embroidered-heavyweight-t-shirt-1", "Khaki"], ["embroidered-short-sleeve-t-shirt-tri-blend-fabric", "Emerald Triblend"], ["attiregeeks-embroidered-heavyweight-t-shirt", "True Navy"]],
  },
  "polo-t-shirts": {
    line: "Smart enough for dinner, easy enough for the drive home.",
    image: "/media/banners/polo.webp",
    photos: {
      "attiregeeks-mens-premium-polo|Black": "/media/banners/polo-black.webp",
      "attiregeeks-mens-premium-polo|Navy": "/media/banners/polo-navy.webp",
      "attiregeeks-mens-premium-polo|Steel Grey": "/media/banners/polo-steel-grey.webp",
      "attiregeeks-mens-premium-polo|Cool Heather": "/media/banners/polo-cool-heather.webp",
      "attiregeeks-mens-premium-polo-1|Red": "/media/banners/polo-red.webp",
      "attiregeeks-mens-premium-polo-1|White": "/media/banners/polo-white.webp",
      "attiregeeks-mens-premium-polo-1|Stone": "/media/banners/polo.webp",
    },
  },
  "essential-hoodies": {
    line: "The hoodie you reach for first, with a quiet reminder: Believe in God.",
    rail: [["attiregeeks-originals-hoodie", "Charcoal Melange"], ["attiregeeks-i-am-the-danger-edition", "Burgundy"], ["attiregeeks-originals", "White"]],
  },
  "men-buttoned-essentials-shirts": { line: "For the days you want to look sharp and still feel like yourself.", rail: [["attiregeeks-premium-button-shirt", ""], ["attiregeeks-button-shirt", ""]] },
  "men-s-sweatshirts-street-ready-comfort-attiregeeks": {
    line: "Soft, simple layers for cool days and slow mornings.",
    rail: [["attiregeeks-premium-sweatshirt", "Vintage Black"], ["attiregeeks-premium-sweatshirt", "Latte"], ["attiregeeks-premium-sweatshirt", "Forest Green"]],
  },
  "cropped-graphic-hoodies-bold-comfy-unapologetically-you": {
    line: "A shorter cut, with all the comfort of your favourite hoodie.",
    tone: "rose",
    rail: [["attiregeeks-romantic-blossom", "Military Green"], ["attiregeeks-original-crop-hoodie", "Storm"], ["attiregeeks-original-stay-weird-edition", "Black"]],
  },
  faith: {
    line: "Wear what you believe. God is with you, wherever the day goes.",
    tone: "gold",
    rail: [["attiregeeks-originals", "White"], ["blessed-t-shirt", "Oxblood Black"], ["holy-spirit-hoodie", "Dusty Rose"]],
  },
  "typography-t-shirts": {
    line: "The ones that don’t fit a label. Pick the one that sounds like you.",
    rail: [["statue-t-shirt", "Heather Autumn"], ["rose-t-shirt", "Maroon"], ["conquer-t-shirt", "Black"]],
  },
  "motivational-t-shirts": {
    line: "For the days you need a reminder to keep going.",
    tone: "clay",
    rail: [["push-your-limits-attiregeeks-1", "Natural / Black"], ["unlimited-t-shirt", "Maroon"], ["you-are-enough-t-shirt", "Heather Emerald"]],
  },
  "love-t-shirts": {
    line: "Say it without saying a word.",
    tone: "rose",
    rail: [["heart-t-shirt-1", "Sage"], ["black-heart-t-shirt", "Toast"], ["all-you-need-is-love-t-shirt-1", "Heather Midnight Navy"]],
  },
  "funny-t-shirts": {
    line: "Wear the joke and let them catch up.",
    tone: "sage",
    rail: [["stay-weird-t-shirt", "Black"], ["unisex-t-shirt", "Maroon"], ["game-over-t-shirt", "Heather Midnight Navy"]],
  },
  "gym-t-shirts": {
    line: "For training days and everything after.",
    tone: "slate",
    rail: [["push-harder-t-shirt", "Brown"], ["push-your-limits-t-shirt", "Heather Dust"], ["push-your-limits-attiregeeks-1", "Heather Gray / Black"]],
  },
  "typography-hoodies": {
    line: "Graphic hoodies with a little more to say.",
    rail: [["urban-dreamscape-hoodie", "Bone"], ["holy-spirit-hoodie", "Navy Blazer"], ["statue-hoodie", "Forest Green"]],
  },
  "motivational-hoodies": {
    line: "Something warm to wear while you keep going.",
    tone: "clay",
    rail: [["unlimited-hoodie", "Military Green"], ["conquer-hoodie", "Navy Blazer"], ["push-your-limits-hoodie", "Vintage Black"]],
  },
  "love-hoodies": {
    line: "A warm way to say it.",
    tone: "rose",
    rail: [["rose-hoodie-attiregeeks", "Bone"], ["love-heart-hoodie-attiregeeks", "Maroon"], ["love-yourself-hoodie-attiregeeks", "Black"]],
  },
  "funny-hoodies": {
    line: "Serious comfort, not-so-serious messages.",
    tone: "sage",
    rail: [["stay-weird-hoodie", "Forest Green"], ["easily-distracted-by-snails-hoodie", "Military Green"], ["stay-weird-hoodie", "Carbon Grey"]],
  },
  "gym-hoodies": {
    line: "For the warm-up, the last set and the walk home.",
    tone: "slate",
    rail: [["push-your-limits-hoodie", "Carbon Grey"], ["push-your-limits-hoodie", "Maroon"], ["push-your-limits-hoodie", "Vintage Black"]],
  },
  accessories: { line: "Small pieces that carry the same message.", image: "/media/banners/accessories.webp" },
};

/** The products a banner shows before the owner picks others, as the picker in /admin/theme lists them. */
export function originalPicks(b: CollectionBanner): { handle: string; colour: string }[] {
  const picks = b.image ? Object.entries(b.photos ?? {}).filter(([, photo]) => photo === b.image).map(([key]) => key.split("|") as [string, string]) : (b.rail ?? []);
  return picks.map(([handle, colour]) => ({ handle, colour }));
}
