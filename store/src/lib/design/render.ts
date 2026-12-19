import { allFontFiles } from "./fonts";

type ResvgCtor = new (
  svg: string,
  opts: { fitTo?: { mode: "width"; value: number }; font?: { fontBuffers: Uint8Array[]; loadSystemFonts?: boolean; defaultFontFamily?: string }; background?: string },
) => { render(): { asPng(): Uint8Array; free?(): void }; free?(): void };

const ASSET_RE = /href="asset:(\/[^"]+\.png)"/g;

function base64(bytes: Uint8Array) {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/**
 * Turns a design SVG into a transparent PNG with resvg (WebAssembly, runs in the
 * Worker and in Node). `load` reads a file from public/, e.g. a font or the logo.
 */
export async function renderDesignPng(svg: string, opts: { Resvg: ResvgCtor; load: (path: string) => Promise<Uint8Array>; width: number }) {
  const assets = new Map<string, string>();
  for (const m of svg.matchAll(ASSET_RE)) if (!assets.has(m[1])) assets.set(m[1], `data:image/png;base64,${base64(await opts.load(m[1]))}`);
  const resolved = svg.replace(ASSET_RE, (_, p: string) => `href="${assets.get(p)}"`);
  const fontBuffers = await Promise.all(allFontFiles().map(opts.load));
  const r = new opts.Resvg(resolved, { fitTo: { mode: "width", value: opts.width }, font: { fontBuffers, loadSystemFonts: false, defaultFontFamily: "Space Mono" } });
  const img = r.render();
  const png = img.asPng();
  img.free?.();
  r.free?.();
  return png;
}

/** Print file width in pixels: 12 in at 200 dpi (Printful asks for 150 dpi or more). */
export const PRINT_WIDTH = 2400;
