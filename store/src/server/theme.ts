import "server-only";
import { cache } from "react";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { MAX_ON_BANNER } from "@/lib/collection-banners";
import { CHANNEL_RE } from "@/lib/whatsapp-channel";

/**
 * The homepage look, edited by the owner in /admin/theme and stored in the settings table.
 * Anything left blank falls back to the defaults below.
 * HERO_VIDEO_URL / HERO_VIDEO_MOBILE_URL / ANNOUNCEMENT_TEXT in Cloudflare still work, but a value saved here wins.
 */
const link = z.string().trim().max(500);
const short = z.string().trim().max(200);

export const tileSchema = z.object({ slug: short, title: short, image: link });

/** One garment on the homepage rail. An empty colour means the product's first one. */
export const railItemSchema = z.object({ handle: short, colour: short });

/** A picture uploaded for the logo or favicon. These go on every page and in emails, so only our own uploads are accepted. */
const upload = z.string().regex(/^(\/uploads\/theme\/[\w-]+\.png)?$/, "Upload the logo or favicon again");

export const themeSchema = z.object({
  /** Empty = the original logo and icons (lib/storefront.ts). appleIcon is the favicon for iPhone home screens. */
  brand: z.object({ logo: upload, favicon: upload, appleIcon: upload }),
  /** "stone" = Soft Stone (Dec 2026), "night" = the original dark neon look. The store emails follow it too. */
  look: z.object({ style: z.enum(["stone", "night"]) }),
  announcement: z.object({ text: short, link }),
  hero: z.object({ style: z.enum(["wardrobe", "video"]), rail: z.array(railItemSchema).max(16), desktopVideo: link, mobileVideo: link, poster: link, buttonText: short, buttonLink: link }),
  strip: z.object({
    eyebrow: short,
    title: short,
    primaryText: short,
    primaryLink: link,
    secondaryText: short,
    secondaryLink: link,
    points: z.array(short).max(5),
  }),
  /** The homepage's New Launches section (the newest products). */
  launches: z.object({ show: z.boolean() }),
  /** The new visitor offer: the bar that pops up and the percentage new codes take off. */
  offer: z.object({ show: z.boolean(), percent: z.number().int().min(1).max(50) }),
  /** The WhatsApp Channel customers can follow for offers. Empty hides every link to it. */
  whatsapp: z.object({ channel: z.string().refine((v) => !v || CHANNEL_RE.test(v), "The WhatsApp Channel link looks like https://whatsapp.com/channel/0029Va…") }),
  featured: z.object({ title: short, handles: z.array(short).max(24), count: z.number().int().min(1).max(24), buttonText: short, buttonLink: link }),
  collections: z.object({ title: short, tiles: z.array(tileSchema).max(9) }),
  /** Collection page banners the owner changed, by collection slug. Anything blank or missing uses lib/collection-banners.ts. */
  banners: z.object({ show: z.boolean(), changed: z.record(short, z.object({ line: short, image: link, rail: z.array(railItemSchema).max(MAX_ON_BANNER).default([]) })) }),
  // Tracking IDs go into an inline script, so only their exact shapes are accepted. "off" turns one off.
  tracking: z.object({
    ga: z.string().trim().regex(/^(G-[A-Z0-9]{4,20}|off)$/i, "Google Analytics ID looks like G-XXXXXXX (or off)"),
    ads: z.string().trim().regex(/^(AW-\d{4,20}|off)$/i, "Google Ads ID looks like AW-1234567890 (or off)"),
    meta: z.string().trim().regex(/^(\d{6,20}|off)$/i, "Meta Pixel ID is only numbers (or off)"),
  }),
});

export type Theme = z.infer<typeof themeSchema>;
export type ThemeTile = z.infer<typeof tileSchema>;

/** The Essentials hoodies first, then graphic pieces. Their cut-out pictures are ready-made in wardrobe-hero.tsx. */
const DEFAULT_RAIL = [
  { handle: "attiregeeks-originals-hoodie", colour: "Charcoal Melange" },
  { handle: "attiregeeks-i-am-the-danger-edition", colour: "Burgundy" },
  { handle: "attiregeeks-original-never-stop-trying-edition", colour: "Bottle green" },
  { handle: "attiregeeks-originals", colour: "White" },
  { handle: "attiregeeks-x-champion-tie-dye-hoodie", colour: "Navy" },
  { handle: "attiregeeks-stay-weird-edition", colour: "Black" },
  { handle: "heart-t-shirt-1", colour: "Sage" },
  { handle: "urban-dreamscape-hoodie", colour: "Bone" },
  { handle: "black-heart-t-shirt", colour: "Heather Natural" },
  { handle: "push-your-limits-hoodie", colour: "Carbon Grey" },
];

export const DEFAULT_THEME: Theme = {
  brand: { logo: "", favicon: "", appleIcon: "" },
  look: { style: "stone" },
  announcement: { text: "Made to order · Ships worldwide · 14-day returns", link: "/collections/all" },
  hero: { style: "wardrobe", rail: DEFAULT_RAIL, desktopVideo: "/media/video/hero-desktop.mp4", mobileVideo: "/media/video/hero-mobile.mp4", poster: "", buttonText: "Shop Essentials", buttonLink: "/collections/essential-hoodies" },
  strip: {
    eyebrow: "Believe in God",
    title: "Faith-inspired streetwear",
    primaryText: "Shop hoodies",
    primaryLink: "/collections/essential-hoodies",
    secondaryText: "Shop tees",
    secondaryLink: "/collections/men-t-shirts-attiregeeks",
    points: ["Made to order", "Ships Worldwide", "14-day returns"],
  },
  launches: { show: true },
  offer: { show: true, percent: 10 },
  whatsapp: { channel: "" },
  // No handles picked = the first few products of the button's collection (Essential Hoodies), like before.
  featured: { title: "Wear What You Believe", handles: [], count: 4, buttonText: "View all", buttonLink: "/collections/essential-hoodies" },
  collections: {
    title: "Collections",
    tiles: [
      { slug: "cropped-graphic-hoodies-bold-comfy-unapologetically-you", title: "Women’s Cropped Graphic Hoodies", image: "" },
      { slug: "love-t-shirts", title: "Love Tees", image: "" },
      { slug: "motivational-hoodies", title: "Motivational Hoodies", image: "" },
    ],
  },
  banners: { show: true, changed: {} },
  // The IDs from the old Shopify store.
  tracking: { ga: "G-1V0C74P3Y6", ads: "AW-17501535170", meta: "2000468010712008" },
};

/** Saved values over the defaults. Blank text falls back; lists (featured picks, tiles, points) are kept as saved. */
type EnvDefaults = Partial<{ desktopVideo: string; mobileVideo: string; announcement: string; ga: string; ads: string; meta: string }>;

export function mergeTheme(saved: unknown, envDefaults: EnvDefaults = {}): Theme {
  const base: Theme = structuredClone(DEFAULT_THEME);
  if (envDefaults.desktopVideo) base.hero.desktopVideo = envDefaults.desktopVideo;
  if (envDefaults.mobileVideo) base.hero.mobileVideo = envDefaults.mobileVideo;
  if (envDefaults.announcement) base.announcement.text = envDefaults.announcement;
  for (const k of ["ga", "ads", "meta"] as const) if (envDefaults[k]) base.tracking[k] = envDefaults[k];
  if (!saved || typeof saved !== "object") return base;
  const out = base as unknown as Record<string, Record<string, unknown>>;
  for (const [section, values] of Object.entries(saved as Record<string, unknown>)) {
    if (!(section in out) || !values || typeof values !== "object") continue;
    for (const [key, value] of Object.entries(values as Record<string, unknown>)) {
      if (!(key in out[section])) continue;
      if (typeof value === "string" && value.trim() === "" && key !== "poster" && key !== "image") continue;
      if (typeof value !== typeof out[section][key] || Array.isArray(value) !== Array.isArray(out[section][key])) continue;
      out[section][key] = value;
    }
  }
  const parsed = themeSchema.safeParse(out);
  return parsed.success ? parsed.data : base;
}

/** The current homepage look (once per request). */
export const getTheme = cache(async (): Promise<Theme> => {
  const env = {
    desktopVideo: process.env.HERO_VIDEO_URL,
    mobileVideo: process.env.HERO_VIDEO_MOBILE_URL,
    announcement: process.env.ANNOUNCEMENT_TEXT,
    ga: process.env.GA_MEASUREMENT_ID,
    ads: process.env.GOOGLE_ADS_ID,
    meta: process.env.META_PIXEL_ID,
  };
  try {
    const [row] = await db.select().from(schema.settings).where(eq(schema.settings.key, "theme"));
    return mergeTheme(row?.value, env);
  } catch (e) {
    // Table not created yet (migration not run): show the defaults rather than break the store.
    console.error("getTheme failed", e);
    return mergeTheme(null, env);
  }
});

export async function saveTheme(theme: Theme) {
  const value = themeSchema.parse(theme);
  await db
    .insert(schema.settings)
    .values({ key: "theme", value, updatedAt: new Date() })
    .onConflictDoUpdate({ target: schema.settings.key, set: { value, updatedAt: new Date() } });
}

export async function resetTheme() {
  await db.delete(schema.settings).where(eq(schema.settings.key, "theme"));
}
