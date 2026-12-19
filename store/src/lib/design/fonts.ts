import metrics from "./font-metrics.json";

/**
 * Fonts the design bot sets type in. The .ttf files are in public/media/design/fonts
 * (all free for commercial use: SIL Open Font License or Apache 2.0) and
 * font-metrics.json holds each one's character widths, so layouts can fit text
 * exactly without loading the font. Regenerate the JSON if a font is added.
 */
export const FONTS = {
  anton: "Anton-Regular",
  bebas: "BebasNeue-Regular",
  archivo: "ArchivoBlack-Regular",
  serif: "DMSerifDisplay-Regular",
  serifItalic: "DMSerifDisplay-Italic",
  abril: "AbrilFatface-Regular",
  mono: "SpaceMono-Regular",
  monoBold: "SpaceMono-Bold",
  script: "Yellowtail-Regular",
  pinyon: "PinyonScript-Regular",
} as const;

export type FontKey = keyof typeof FONTS;
type Metric = { family: string; style: string; capH: number; xH: number; adv: Record<string, number>; asc: number; desc: number };
const M = metrics as unknown as Record<string, Metric>;

export const fontFile = (k: FontKey) => `/media/design/fonts/${FONTS[k]}.ttf`;
export const allFontFiles = () => (Object.keys(FONTS) as FontKey[]).map(fontFile);
export const metric = (k: FontKey) => M[FONTS[k]];

/** SVG attributes that select this font. */
export function fontAttrs(k: FontKey) {
  const m = metric(k);
  const italic = /italic/i.test(m.style);
  const bold = /bold/i.test(m.style);
  return `font-family="${m.family}"${italic ? ' font-style="italic"' : ""}${bold ? ' font-weight="700"' : ""}`;
}

/** Width of `text` set in font `k` at `size`, with `spacing` added after every character (as SVG letter-spacing does). */
export function textWidth(k: FontKey, text: string, size: number, spacing = 0) {
  const adv = metric(k).adv;
  let w = 0;
  for (const ch of text) w += adv[ch] ?? adv["n"] ?? 0.55;
  return w * size + spacing * [...text].length;
}

/** Font size that makes `text` exactly `width` wide. */
export const sizeForWidth = (k: FontKey, text: string, width: number, spacingEm = 0) => {
  const per = textWidth(k, text, 1) + spacingEm * [...text].length;
  return per > 0 ? width / per : width;
};

/** Greedy word wrap to `maxWidth`. */
export function wrap(k: FontKey, text: string, size: number, maxWidth: number, spacing = 0) {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word;
    if (line && textWidth(k, next, size, spacing) > maxWidth) {
      lines.push(line);
      line = word;
    } else line = next;
  }
  if (line) lines.push(line);
  return lines;
}
