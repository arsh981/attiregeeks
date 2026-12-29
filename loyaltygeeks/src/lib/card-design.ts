/** Wallet card design: colors and image sizes. Shared by the server and the card designer in the browser. */

export type CardColors = { backgroundColor: string; textColor: string; labelColor: string };
/** What the card's scan code is: a square QR code, or a classic barcode (Code 128) for counter scanners. */
export type BarcodeFormat = "qr" | "code128";
export const isBarcodeFormat = (v: unknown): v is BarcodeFormat => v === "qr" || v === "code128";
export type CardDesign = CardColors & { version: number; images: string[]; barcode: BarcodeFormat };

export const DEFAULT_COLORS: CardColors = { backgroundColor: "#6d28d9", textColor: "#ffffff", labelColor: "#e9d5ff" };
export const DEFAULT_DESIGN: CardDesign = { ...DEFAULT_COLORS, version: 0, images: [], barcode: "qr" };

/**
 * Every image file a card can have, by the name Apple Wallet expects, with its pixel size
 * and how the upload is fitted. "logo" files come from the logo upload, "banner" files from
 * the banner image. google-logo.png and hero.png are for Google Wallet.
 */
export const CARD_IMAGE_SPECS = {
  "logo.png": { from: "logo", w: 160, h: 50, fit: "contain" },
  "logo@2x.png": { from: "logo", w: 320, h: 100, fit: "contain" },
  "logo@3x.png": { from: "logo", w: 480, h: 150, fit: "contain" },
  "icon.png": { from: "logo", w: 29, h: 29, fit: "contain" },
  "icon@2x.png": { from: "logo", w: 58, h: 58, fit: "contain" },
  "icon@3x.png": { from: "logo", w: 87, h: 87, fit: "contain" },
  "google-logo.png": { from: "logo", w: 660, h: 660, fit: "pad" },
  "strip.png": { from: "banner", w: 375, h: 123, fit: "cover" },
  "strip@2x.png": { from: "banner", w: 750, h: 246, fit: "cover" },
  "strip@3x.png": { from: "banner", w: 1125, h: 369, fit: "cover" },
  "hero.png": { from: "banner", w: 1032, h: 336, fit: "cover" },
} as const;
export type CardImageName = keyof typeof CARD_IMAGE_SPECS;
export type CardImageKind = "logo" | "banner";

/** The files that go inside an Apple Wallet pass (the rest are for Google). */
export const APPLE_IMAGE_NAMES = (Object.keys(CARD_IMAGE_SPECS) as CardImageName[]).filter((n) => /^(logo|icon|strip)/.test(n));

/** The logo on the ordering page, when the business uploads one just for it. Kept beside the card images. */
export const STORE_LOGO = { name: "store-logo.png", w: 640, h: 320, maxBytes: 600_000 } as const;

export const isCardImageName = (n: string): n is CardImageName => Object.hasOwn(CARD_IMAGE_SPECS, n);
export const imageNamesFor = (kind: CardImageKind) =>
  (Object.keys(CARD_IMAGE_SPECS) as CardImageName[]).filter((n) => CARD_IMAGE_SPECS[n].from === kind);

const HEX = /^#[0-9a-f]{6}$/i;
export const isHexColor = (s: string) => HEX.test(s);

/** "#6d28d9" -> "rgb(109, 40, 217)" (Apple's format). */
export function hexToRgb(hex: string) {
  const n = parseInt(hex.slice(1), 16);
  return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`;
}

