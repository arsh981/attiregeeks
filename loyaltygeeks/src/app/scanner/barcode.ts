import { BinaryBitmap, Code128Reader, DecodeHintType, HybridBinarizer, RGBLuminanceSource } from "@zxing/library";

const reader = new Code128Reader();
const hints = new Map([[DecodeHintType.TRY_HARDER, true]]);

/**
 * Reads a classic barcode (Code 128, used by barcode-style wallet cards) from canvas pixels.
 * Returns the text, or null when there's no barcode in view.
 */
export function readBarcode(rgba: Uint8ClampedArray, width: number, height: number): string | null {
  const lum = new Uint8ClampedArray(width * height);
  for (let i = 0, j = 0; j < lum.length; i += 4, j++) lum[j] = (rgba[i] * 77 + rgba[i + 1] * 150 + rgba[i + 2] * 29) >> 8;
  try {
    // Scans several rows across the image (and rotated, with TRY_HARDER).
    return reader.decode(new BinaryBitmap(new HybridBinarizer(new RGBLuminanceSource(lum, width, height))), hints).getText();
  } catch {
    return null;
  }
}
