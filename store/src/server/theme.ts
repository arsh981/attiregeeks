import "server-only";
import { cache } from "react";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";

/**
 * The homepage look, edited by the owner in /admin/theme and stored in the settings table.
 * Anything left blank falls back to the defaults below (what the site looked like when it moved off Shopify).
 * HERO_VIDEO_URL / HERO_VIDEO_MOBILE_URL / ANNOUNCEMENT_TEXT in Cloudflare still work, but a value saved here wins.
 */
const link = z.string().trim().max(500);
const short = z.string().trim().max(200);

export const tileSchema = z.object({ slug: short, title: short, image: link });

export const themeSchema = z.object({
  announcement: z.object({ text: short, link }),
  hero: z.object({ desktopVideo: link, mobileVideo: link, poster: link, buttonText: short, buttonLink: link }),
  strip: z.object({
    eyebrow: short,
    title: short,
    primaryText: short,
    primaryLink: link,
    secondaryText: short,
    secondaryLink: link,
    points: z.array(short).max(5),
  }),
  featured: z.object({ title: short, handles: z.array(short).max(24), count: z.number().int().min(1).max(24), buttonText: short, buttonLink: link }),
  collections: z.object({ title: short, tiles: z.array(tileSchema).max(9) }),
});

export type Theme = z.infer<typeof themeSchema>;
export type ThemeTile = z.infer<typeof tileSchema>;

export const DEFAULT_THEME: Theme = {
  announcement: { text: "Made to order · Ships worldwide · 14-day returns", link: "/collections/all" },
  hero: { desktopVideo: "/media/video/hero-desktop.mp4", mobileVideo: "/media/video/hero-mobile.mp4", poster: "", buttonText: "Shop Essentials", buttonLink: "/collections/essential-hoodies" },
  strip: {
    eyebrow: "Believe in God",
    title: "Faith-inspired streetwear",
    primaryText: "Shop hoodies",
    primaryLink: "/collections/essential-hoodies",
    secondaryText: "Shop tees",
    secondaryLink: "/collections/men-t-shirts-attiregeeks",
    points: ["Made to order", "Ships Worldwide", "14-day returns"],
  },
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
};

/** Saved values over the defaults. Blank text falls back; lists (featured picks, tiles, points) are kept as saved. */
export function mergeTheme(saved: unknown, envDefaults: Partial<{ desktopVideo: string; mobileVideo: string; announcement: string }> = {}): Theme {
  const base: Theme = structuredClone(DEFAULT_THEME);
  if (envDefaults.desktopVideo) base.hero.desktopVideo = envDefaults.desktopVideo;
  if (envDefaults.mobileVideo) base.hero.mobileVideo = envDefaults.mobileVideo;
  if (envDefaults.announcement) base.announcement.text = envDefaults.announcement;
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
  const env = { desktopVideo: process.env.HERO_VIDEO_URL, mobileVideo: process.env.HERO_VIDEO_MOBILE_URL, announcement: process.env.ANNOUNCEMENT_TEXT };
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
