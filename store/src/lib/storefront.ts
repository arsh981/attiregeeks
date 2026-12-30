import { LIVE_SWATCHES } from "./swatches";
import type { Brand } from "./brand";

/**
 * Look-and-feel settings copied from the AttireGeeks Shopify theme.
 * The logo, share image, hero videos and product photos were copied off
 * Shopify into public/media, so nothing breaks when Shopify is cancelled.
 * A logo or favicon uploaded in /admin/theme replaces these; without one, LOGO_URL in Cloudflare still overrides the logo. The homepage video, featured items and texts are set in /admin/theme.
 */
export const LOGOS: Record<Brand, string> = {
  attire: "/media/brand/attire_geeks_black.png",
  wellness: "/media/brand/wellness_geeks_black.png",
};

/** Logo on a white 1200x628 card, for link previews. */
export const SHARE_IMAGES: Record<Brand, string> = {
  attire: "/media/brand/attiregeeks-og.png",
  wellness: "/media/brand/wellnessgeeks-og.png",
};

/** Turns a /media/... path into a full address, for emails, Stripe and link previews. */
export function absoluteUrl(url: string, origin = process.env.APP_URL || "http://localhost:3000") {
  return url.startsWith("/") ? `${origin.replace(/\/$/, "")}${url}` : url;
}

/** The browser tab icon and iPhone home screen icon: the ones uploaded in /admin/theme, or the originals. */
export function iconsFor(favicon: string, appleIcon: string) {
  return favicon ? { icon: favicon, apple: appleIcon || favicon } : { icon: "/media/brand/icon.png", apple: "/media/brand/apple-icon.png" };
}

/** Full address of the logo (emails need one). `uploaded` is the AttireGeeks logo from /admin/theme, if any. */
export function logoFor(brand: Brand, uploaded = "") {
  return absoluteUrl((brand === "attire" && uploaded) || (brand === "attire" ? process.env.LOGO_URL : process.env.WELLNESS_LOGO_URL) || LOGOS[brand]);
}

export function announcement() {
  return process.env.ANNOUNCEMENT_TEXT || "Made to order · Ships worldwide · 14-day returns";
}

export const HELP_LINKS = [
  { label: "About Us", href: "/pages/about-us" },
  { label: "FAQ", href: "/pages/faq" },
  { label: "Contact", href: "/pages/contact" },
];

export const POLICY_LINKS = [
  { label: "Refund policy", href: "/pages/refund-policy" },
  { label: "Privacy policy", href: "/pages/privacy-policy" },
  { label: "Terms of service", href: "/pages/terms-of-service" },
  { label: "Shipping policy", href: "/pages/shipping-policy" },
  { label: "Contact information", href: "/pages/contact-information" },
  { label: "Legal notice", href: "/pages/legal-notice" },
];

export const SOCIALS = [
  { label: "Facebook", href: "https://www.facebook.com/profile.php?id=61582501196062" },
  { label: "Instagram", href: "https://instagram.com/attiregeeks/" },
  { label: "YouTube", href: "https://www.youtube.com/@attiregeeks" },
  { label: "TikTok", href: "https://www.tiktok.com/@attiregeeks" },
  { label: "Snapchat", href: "https://www.snapchat.com/add/attiregeeks/" },
] as const;

export const FOOTER_ABOUT: Record<Brand, string> = {
  attire:
    "AttireGeeks is faith-inspired streetwear, designed in BC. Every piece carries a message of faith, love or grit, and is printed or embroidered just for you when you order. Believe in God. Believe in yourself.",
  wellness: "WellnessGeeks is wellness by the AttireGeeks family. Pure Himalayan shilajit, packed and shipped by our own team.",
};

export function whatsappLink() {
  const number = process.env.WHATSAPP_NUMBER ?? "17789099555";
  if (!number) return null;
  return `https://wa.me/${number}?text=${encodeURIComponent("Hi AttireGeeks, I have a question about your clothing.")}`;
}

/** Tawk.to live chat: both IDs are in the widget code, embed.tawk.to/<property>/<widget>. */
export function liveChatIds() {
  const propertyId = process.env.TAWK_PROPERTY_ID?.trim();
  const widgetId = process.env.TAWK_WIDGET_ID?.trim() || "default";
  return propertyId ? { propertyId, widgetId } : null;
}

export const PAYMENT_METHODS = ["Visa", "Mastercard", "Amex", "Apple Pay", "Google Pay", "Discover"];

/** Swatch colours for Printful colour names; anything unknown shows as a text button. */
const SWATCHES: Record<string, string> = {
  black: "#111111",
  white: "#ffffff",
  burgundy: "#7a0f22",
  maroon: "#5b1a24",
  "charcoal melange": "repeating-linear-gradient(45deg,#555 0 3px,#777 3px 6px)",
  charcoal: "#3b3b3b",
  "burnt orange": "#c85a10",
  navy: "#1b2340",
  "french navy": "#1c2541",
  "dark grey heather": "#4b4b4f",
  "heather grey": "#a8a8ad",
  "sport grey": "#9d9fa3",
  grey: "#8c8c8c",
  "athletic heather": "#b8b8bc",
  "baby blue": "#a9cbea",
  "light blue": "#a7c8e6",
  "carolina blue": "#7ba4dd",
  red: "#c4161c",
  "true red": "#c8102e",
  purple: "#5a2d82",
  "team purple": "#4d2a7c",
  pink: "#f4a7c0",
  "light pink": "#f6c6d3",
  green: "#2e7d32",
  "forest green": "#22402d",
  "military green": "#5c6141",
  "olive green": "#5f6b3a",
  brown: "#5a3c28",
  "dark chocolate": "#3b2a22",
  sand: "#d9c7a4",
  natural: "#efe7d6",
  cream: "#f2ead6",
  storm: "#5d6066",
  "mulled berry": "#6a2a45",
  "steel blue": "#4a6a8a",
  "royal blue": "#1f4fa3",
  yellow: "#f2cf3a",
  gold: "#e0ad3a",
  mustard: "#d4a12a",
};

export function swatchFor(name: string): string | null {
  const key = name.trim().toLowerCase();
  return LIVE_SWATCHES[key] ?? SWATCHES[key] ?? null;
}

export function isColourOption(name: string) {
  return /^colou?r$/i.test(name.trim());
}
