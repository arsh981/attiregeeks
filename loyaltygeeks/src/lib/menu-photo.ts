/** Menu item photos: the two sizes kept per item, shared by the browser (which shrinks) and the server (which checks). */

export const MENU_PHOTO_SIZES = {
  /** Square, for the list. Shown at 96px, so sharp on 3x phones. */
  small: { px: 288, maxBytes: 40_000 },
  /** The whole photo, longest side, for when a customer taps it. */
  large: { px: 900, maxBytes: 180_000 },
} as const;

export type MenuPhotoSize = keyof typeof MENU_PHOTO_SIZES;
/** Base64 JPEGs. */
export type MenuPhoto = Record<MenuPhotoSize, string>;
export type MenuPhotoUrls = Record<MenuPhotoSize, string>;
