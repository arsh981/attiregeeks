import { DEFAULT_COLORS, type CardColors } from "./card-design";

/** Colors of a business's customer pages, worked out from its wallet card colors so both match. */

/** Used until a business picks its own card colors. */
const HOUSE: CardColors = { backgroundColor: "#1f1430", textColor: "#ffffff", labelColor: "#d9cdf0" };
const WHITE = "#ffffff";
const INK = "#111111";
/** Smallest contrast that's still easy to read (WCAG AA). */
const READABLE = 4.5;

const channels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

/** `amount` of `b` mixed into `a` (0 to 1). */
export function mix(a: string, b: string, amount: number) {
  const [x, y] = [channels(a), channels(b)];
  return `#${x.map((v, i) => Math.round(v + (y[i] - v) * amount).toString(16).padStart(2, "0")).join("")}`;
}

export function contrast(a: string, b: string) {
  const [hi, lo] = [a, b]
    .map((hex) => {
      const [r, g, bl] = channels(hex).map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
      return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
    })
    .sort((m, n) => n - m);
  return (hi + 0.05) / (lo + 0.05);
}

/** CSS variables for the customer pages. Every "brand-*" utility inside them turns into the store's color. */
export function storeTheme(card: CardColors): Record<`--${string}`, string> {
  const { backgroundColor: bg, textColor, labelColor } =
    card.backgroundColor.toLowerCase() === DEFAULT_COLORS.backgroundColor ? HOUSE : card;
  const readable = (color: string, on: string) => contrast(color, on) >= READABLE;
  const ink = readable(textColor, bg) ? textColor : contrast(WHITE, bg) >= contrast(INK, bg) ? WHITE : INK;

  // Buttons and links sit on white, so a pale card color can't be used for them as it is.
  let accent = [bg, textColor, labelColor].find((c) => readable(c, WHITE)) ?? bg;
  while (!readable(accent, WHITE)) accent = mix(accent, "#000000", 0.1);

  return {
    "--store-bg": bg,
    "--store-ink": ink,
    "--store-label": readable(labelColor, bg) ? labelColor : ink,
    "--color-brand-50": mix(WHITE, accent, 0.05),
    "--color-brand-100": mix(WHITE, accent, 0.1),
    "--color-brand-200": mix(WHITE, accent, 0.2),
    "--color-brand-300": mix(WHITE, accent, 0.38),
    "--color-brand-400": mix(WHITE, accent, 0.6),
    "--color-brand-500": mix(WHITE, accent, 0.8),
    "--color-brand-600": accent,
    "--color-brand-700": mix(accent, "#000000", 0.18),
    "--color-brand-800": mix(accent, "#000000", 0.32),
    "--color-brand-900": mix(accent, "#000000", 0.45),
    "--color-brand-950": mix(accent, "#000000", 0.65),
  };
}
