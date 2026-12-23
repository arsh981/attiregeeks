import { fontAttrs, metric, sizeForWidth, textWidth, wrap, type FontKey } from "./fonts";

/**
 * Typography layouts for the daily design bot, in the style of the shop's own
 * graphic tees: a big headline, a small caption, a one-line meaning and the
 * AttireGeeks signature. Each returns an SVG for a 12 × 16 in print area
 * (1800 × 2400 units, 150 units per inch) with a transparent background.
 */

export const W = 1800;
export const H = 2400;

export type Phrase = {
  /** Stable id, e.g. "mot-001". Each phrase is used once. */
  id: string;
  /** Headline. "|" forces a line break. */
  h: string;
  /** Optional script accent word or short line ("never quit"). */
  a?: string;
  /** Small caption, set in spaced capitals. */
  c: string;
  /** The meaning: one sentence printed small and used in the product description. */
  m: string;
  /** Optional reference, e.g. a Bible verse ("Philippians 4:13"). */
  r?: string;
  /** Force a layout instead of the rotation. */
  layout?: LayoutId;
};

export type Ink = { ink: string; accent: string; logo: "white" | "black" };
export type LayoutId = "stack" | "script" | "verse" | "editorial" | "badge" | "echo";
export const LAYOUTS: LayoutId[] = ["stack", "script", "verse", "editorial", "badge", "echo"];

type Ctx = { p: Phrase; ink: Ink; category: string; serial: number };

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const r1 = (n: number) => Math.round(n * 10) / 10;
const lines = (h: string) => h.split("|").map((l) => l.trim()).filter(Boolean);
const flat = (h: string) => lines(h).join(" ");

/** One line of text. `ls` is letter-spacing in units; centred text is nudged so spacing stays symmetric. */
function text(t: string, x: number, y: number, k: FontKey, size: number, fill: string, opts: { anchor?: "start" | "middle" | "end"; ls?: number; extra?: string } = {}) {
  const ls = opts.ls ?? 0;
  const anchor = opts.anchor ?? "middle";
  const dx = anchor === "middle" ? ls / 2 : anchor === "end" ? ls : 0;
  return `<text x="${r1(x + dx)}" y="${r1(y)}" ${fontAttrs(k)} font-size="${r1(size)}"${ls ? ` letter-spacing="${r1(ls)}"` : ""} text-anchor="${anchor}" fill="${fill}"${opts.extra ?? ""}>${esc(t)}</text>`;
}

const capH = (k: FontKey, size: number) => metric(k).capH * size;

/** The AttireGeeks script signature, centred at x with its top at y. Returns svg and height. */
function signature(ink: Ink, cx: number, y: number, width = 330) {
  const h = (width * 366) / 861;
  return { svg: `<image href="asset:/media/design/logo-${ink.logo}.png" x="${r1(cx - width / 2)}" y="${r1(y)}" width="${r1(width)}" height="${r1(h)}"/>`, h };
}

/** Centred paragraph; returns svg and the y below it. */
function paragraph(t: string, cx: number, y: number, k: FontKey, size: number, maxW: number, fill: string, lead = 1.45, anchor: "middle" | "start" = "middle") {
  const ls = wrap(k, t, size, maxW);
  let svg = "";
  ls.forEach((l, i) => (svg += text(l, cx, y + capH(k, size) + i * size * lead, k, size, fill, { anchor })));
  return { svg, bottom: y + capH(k, size) + (ls.length - 1) * size * lead + size * 0.35 };
}

const diamond = (cx: number, cy: number, r: number, fill: string) => `<path d="M${r1(cx)} ${r1(cy - r)}L${r1(cx + r * 0.62)} ${r1(cy)}L${r1(cx)} ${r1(cy + r)}L${r1(cx - r * 0.62)} ${r1(cy)}Z" fill="${fill}"/>`;
const star = (cx: number, cy: number, r: number, fill: string) =>
  `<path d="M${r1(cx)} ${r1(cy - r)}Q${r1(cx + r * 0.12)} ${r1(cy - r * 0.12)} ${r1(cx + r)} ${r1(cy)}Q${r1(cx + r * 0.12)} ${r1(cy + r * 0.12)} ${r1(cx)} ${r1(cy + r)}Q${r1(cx - r * 0.12)} ${r1(cy + r * 0.12)} ${r1(cx - r)} ${r1(cy)}Q${r1(cx - r * 0.12)} ${r1(cy - r * 0.12)} ${r1(cx)} ${r1(cy - r)}Z" fill="${fill}"/>`;
const rule = (x1: number, x2: number, y: number, stroke: string, w = 4) => `<line x1="${r1(x1)}" y1="${r1(y)}" x2="${r1(x2)}" y2="${r1(y)}" stroke="${stroke}" stroke-width="${w}"/>`;
const serialText = (n: number) => `N° ${String(n).padStart(3, "0")}`;

/** A row of small details: "ATTIREGEEKS ✦ DESIGNED IN BC ✦ N° 012". */
function detailRow(c: Ctx, cx: number, y: number, width: number) {
  const parts = ["ATTIREGEEKS", "DESIGNED IN BC", serialText(c.serial)];
  const size = 26;
  const ls = 6;
  const gap = 60;
  const widths = parts.map((t) => textWidth("monoBold", t, size, ls));
  const total = widths.reduce((a, b) => a + b, 0) + gap * (parts.length - 1);
  const scale = total > width ? width / total : 1;
  let x = cx - (total * scale) / 2;
  let svg = "";
  parts.forEach((t, i) => {
    svg += text(t, x, y, "monoBold", size * scale, c.ink.ink, { anchor: "start", ls: ls * scale });
    x += widths[i] * scale;
    if (i < parts.length - 1) {
      svg += star(x + (gap * scale) / 2, y - capH("monoBold", size * scale) / 2, 11 * scale, c.ink.accent);
      x += gap * scale;
    }
  });
  return svg;
}

// --- Layouts ---------------------------------------------------------------

/** Condensed headline lines stretched to one width, like a poster. */
function stack(c: Ctx) {
  const { ink, p } = c;
  const L = lines(p.h);
  const BW = 1440;
  const cx = W / 2;
  let y = 200;
  let svg = text(p.c.toUpperCase(), cx, y + capH("monoBold", 34), "monoBold", 34, ink.ink, { ls: 14 });
  y += capH("monoBold", 34) + 60;
  const accentLine = L.length > 1 ? L.length - 1 : -1;
  // Each line fills the width, but the whole block stays under ~1050 units tall.
  const raw = L.map((l) => sizeForWidth("anton", l.toUpperCase(), BW, 0.01));
  const fits = raw.map((f) => Math.min(f, Math.min(...raw) * 1.6)); // short words don't balloon
  const total = fits.reduce((a, f) => a + capH("anton", f), 0);
  const shrink = Math.min(1, 1050 / total);
  L.forEach((l, i) => {
    const size = Math.min(fits[i] * shrink, 560 / metric("anton").capH);
    const ch = capH("anton", size);
    svg += text(l.toUpperCase(), cx, y + ch, "anton", size, i === accentLine ? ink.accent : ink.ink, { ls: size * 0.01 });
    y += ch + 34;
  });
  y += 36;
  if (p.a) {
    svg += text(p.a, cx, y + 110, "script", 150, ink.accent, { extra: ' transform="rotate(-4 900 0)"' });
    y += 180;
  }
  const para = paragraph(p.m, cx, y, "mono", 30, 1160, ink.ink);
  svg += para.svg;
  y = para.bottom + 50;
  svg += rule(cx - 720, cx + 720, y, ink.ink, 3);
  y += 70;
  svg += detailRow(c, cx, y, 1440);
  y += 60;
  const sig = signature(ink, cx, y);
  return { svg: svg + sig.svg, bottom: y + sig.h };
}

/** Heavy wide word with a script accent written across it (like the shop's "Unlimited"). */
function script(c: Ctx) {
  const { ink, p } = c;
  const word = flat(p.h).toUpperCase();
  const cx = W / 2;
  const size = Math.min(sizeForWidth("archivo", word, 1500, 0.02), 420);
  const ch = capH("archivo", size);
  let y = 330;
  let svg = text(word, cx, y + ch, "archivo", size, ink.ink, { ls: size * 0.02 });
  const accent = p.a ?? p.c;
  const aSize = Math.min(sizeForWidth("script", accent, 1000), ch * 1.15, 300);
  // The script sits on the headline's baseline and hangs below it, overlapping only the bottom edge.
  const base = y + ch + aSize * 0.62;
  svg += `<g transform="rotate(-6 ${cx} ${r1(base)})">${text(accent, cx + 120, base, "script", aSize, ink.accent)}</g>`;
  y = base + aSize * 0.3 + 60;
  svg += text(p.c.toUpperCase(), cx, y + capH("monoBold", 34), "monoBold", 34, ink.ink, { ls: 14 });
  y += capH("monoBold", 34) + 46;
  const para = paragraph(p.m, cx, y, "mono", 28, 1000, ink.ink);
  svg += para.svg;
  y = para.bottom + 40;
  const sig = signature(ink, cx, y, 300);
  return { svg: svg + sig.svg, bottom: y + sig.h };
}

/** Elegant serif lines with a reference, for scripture and quieter words. */
function verse(c: Ctx) {
  const { ink, p } = c;
  const L = lines(p.h);
  const cx = W / 2;
  let y = 220;
  let svg = diamond(cx, y, 26, ink.accent) + rule(cx - 420, cx - 60, y, ink.ink, 3) + rule(cx + 60, cx + 420, y, ink.ink, 3);
  y += 110;
  const size = Math.min(...L.map((l) => sizeForWidth("serif", l, 1380)), L.length === 1 ? 400 : 300);
  L.forEach((l, i) => {
    const k: FontKey = i % 2 === 1 ? "serifItalic" : "serif";
    svg += text(l, cx, y + capH(k, size), k, size, i % 2 === 1 ? ink.accent : ink.ink);
    y += size * 1.02;
  });
  y += 40;
  const ref = (p.r ?? p.c).toUpperCase();
  svg += text(ref, cx, y + capH("monoBold", 34), "monoBold", 34, ink.ink, { ls: 16 });
  y += capH("monoBold", 34) + 70;
  const para = paragraph(p.m, cx, y, "serifItalic", 46, 1200, ink.ink, 1.3);
  svg += para.svg;
  y = para.bottom + 60;
  svg += diamond(cx, y, 18, ink.accent) + rule(cx - 300, cx - 50, y, ink.ink, 3) + rule(cx + 50, cx + 300, y, ink.ink, 3);
  y += 60;
  const sig = signature(ink, cx, y, 320);
  return { svg: svg + sig.svg, bottom: y + sig.h };
}

/** Magazine layout: serial and category up top, big fatface headline, meaning as a footnote. */
function editorial(c: Ctx) {
  const { ink, p, category } = c;
  const L = lines(p.h);
  const x0 = 200;
  const x1 = 1600;
  let y = 210;
  let svg = text(serialText(c.serial), x0, y, "monoBold", 30, ink.ink, { anchor: "start", ls: 8 });
  svg += text(`ATTIREGEEKS / ${category.toUpperCase()}`, x1, y, "monoBold", 30, ink.ink, { anchor: "end", ls: 8 });
  y += 40;
  svg += rule(x0, x1, y, ink.ink, 4);
  y += 80;
  const size = Math.min(...L.map((l) => sizeForWidth("abril", l, x1 - x0)), 330);
  L.forEach((l) => {
    svg += text(l, x0, y + capH("abril", size), "abril", size, ink.ink, { anchor: "start" });
    y += size * 0.98;
  });
  if (p.a) {
    const aSize = Math.min(sizeForWidth("script", p.a, 900), 200);
    svg += text(p.a, x1, y + aSize * 0.45, "script", aSize, ink.accent, { anchor: "end" });
    y += aSize * 0.7;
  }
  y += 50;
  svg += rule(x0, x1, y, ink.ink, 2);
  y += 60;
  svg += text("(MEANING)", x0, y + capH("monoBold", 28), "monoBold", 28, ink.accent, { anchor: "start", ls: 6 });
  const para = paragraph(p.m, x0 + 360, y, "mono", 30, x1 - x0 - 360, ink.ink, 1.45, "start");
  svg += para.svg;
  y = Math.max(para.bottom, y + 40) + 50;
  // Barcode-style detail under the footnote.
  let bx = x0;
  let bars = "";
  const seed = [...p.id].reduce((a, ch) => a * 31 + ch.charCodeAt(0), 7);
  for (let i = 0; bx < x0 + 360; i++) {
    const w = 3 + ((seed >> (i % 13)) & 3) * 3;
    bars += `<rect x="${bx}" y="${r1(y)}" width="${w}" height="90" fill="${ink.ink}"/>`;
    bx += w + 6 + ((seed >> ((i + 5) % 11)) & 1) * 5;
  }
  svg += bars;
  svg += text(p.c.toUpperCase(), x0, y + 130, "mono", 24, ink.ink, { anchor: "start", ls: 6 });
  const sig = signature(ink, x1 - 165, y - 10, 330);
  return { svg: svg + sig.svg, bottom: Math.max(y + 150, y - 10 + sig.h) };
}

/** Round badge: arched caption above and below a bold centre word. */
function badge(c: Ctx) {
  const { ink, p } = c;
  const cx = W / 2;
  const cy = 820;
  const R = 600;
  let svg = `<circle cx="${cx}" cy="${cy}" r="${R}" fill="none" stroke="${ink.ink}" stroke-width="8"/>`;
  svg += `<circle cx="${cx}" cy="${cy}" r="${R - 150}" fill="none" stroke="${ink.ink}" stroke-width="3"/>`;
  const rt = R - 75; // text runs midway in the ring
  svg += `<defs><path id="top" d="M${cx - rt} ${cy} A${rt} ${rt} 0 0 1 ${cx + rt} ${cy}"/><path id="bot" d="M${cx - rt} ${cy} A${rt} ${rt} 0 0 0 ${cx + rt} ${cy}"/></defs>`;
  const topText = p.c.toUpperCase();
  const arc = Math.PI * rt;
  const tSize = Math.min(64, sizeForWidth("monoBold", topText, arc * 0.78, 0.25));
  svg += `<text ${fontAttrs("monoBold")} font-size="${r1(tSize)}" letter-spacing="${r1(tSize * 0.25)}" fill="${ink.ink}" dominant-baseline="middle"><textPath href="#top" startOffset="50%" text-anchor="middle">${esc(topText)}</textPath></text>`;
  const bottom = `DESIGNED IN BC · ${serialText(c.serial)}`;
  svg += `<text ${fontAttrs("monoBold")} font-size="46" letter-spacing="12" fill="${ink.ink}" dominant-baseline="middle"><textPath href="#bot" startOffset="50%" text-anchor="middle" side="left">${esc(bottom)}</textPath></text>`;
  svg += star(cx - rt, cy, 22, ink.accent) + star(cx + rt, cy, 22, ink.accent);
  const L = lines(p.h).map((l) => l.toUpperCase());
  const inner = (R - 150) * 2 * 0.82;
  const size = Math.min(...L.map((l) => sizeForWidth("anton", l, inner * (L.length > 1 ? 0.92 : 1), 0.01)), 420 / L.length + 60);
  const ch = capH("anton", size);
  const gap = 30;
  const block = L.length * ch + (L.length - 1) * gap;
  let y = cy - block / 2 - (p.a ? 50 : 0);
  L.forEach((l, i) => {
    svg += text(l, cx, y + ch, "anton", size, i === L.length - 1 && L.length > 1 ? ink.accent : ink.ink, { ls: size * 0.01 });
    y += ch + gap;
  });
  if (p.a) svg += text(p.a, cx, y + 90, "script", 130, ink.accent);
  const para = paragraph(p.m, cx, cy + R + 80, "mono", 30, 1200, ink.ink);
  svg += para.svg;
  const sig = signature(ink, cx, para.bottom + 50, 320);
  return { svg: svg + sig.svg, bottom: para.bottom + 50 + sig.h };
}

/** The word three times: outlined, solid accent, outlined. Bold streetwear look. */
function echo(c: Ctx) {
  const { ink, p } = c;
  const word = flat(p.h).toUpperCase();
  const cx = W / 2;
  const size = Math.min(sizeForWidth("anton", word, 1480, 0.02), 520);
  const ch = capH("anton", size);
  const gap = 26;
  let y = 200;
  let svg = "";
  for (let i = 0; i < 3; i++) {
    const solid = i === 1;
    svg += text(word, cx, y + ch, "anton", size, solid ? ink.accent : "none", {
      ls: size * 0.02,
      extra: solid ? "" : ` stroke="${ink.ink}" stroke-width="${r1(Math.max(5, size * 0.012))}" stroke-linejoin="round"`,
    });
    y += ch + gap;
  }
  y += 40;
  if (p.a) {
    svg += text(p.a, cx, y + 100, "script", 150, ink.ink);
    y += 170;
  }
  svg += text(p.c.toUpperCase(), cx, y + capH("monoBold", 34), "monoBold", 34, ink.ink, { ls: 14 });
  y += capH("monoBold", 34) + 50;
  const para = paragraph(p.m, cx, y, "mono", 28, 1100, ink.ink);
  svg += para.svg;
  y = para.bottom + 40;
  svg += detailRow(c, cx, y, 1300);
  const sig = signature(ink, cx, y + 50, 300);
  return { svg: svg + sig.svg, bottom: y + 50 + sig.h };
}

const RENDER: Record<LayoutId, (c: Ctx) => { svg: string; bottom: number }> = { stack, script, verse, editorial, badge, echo };

/** Which layouts suit a phrase: one-word layouts need a short headline, the badge needs room in a circle. */
export function layoutsFor(p: Phrase, categoryId?: string): LayoutId[] {
  if (p.layout) return [p.layout];
  const quiet = !categoryId || ["faith", "love", "motivational"].includes(categoryId);
  const L = lines(p.h);
  const longest = Math.max(...L.map((l) => l.length));
  const words = flat(p.h).length;
  const out: LayoutId[] = [];
  if (L.length >= 2 && L.length <= 4 && longest <= 14) out.push("stack");
  if (words <= 10 && (p.a ?? p.c).length <= 18) out.push("script");
  if (quiet && L.length <= 3 && longest <= 22) out.push("verse");
  if (L.length <= 3 && longest <= 18) out.push("editorial");
  if (L.length <= 2 && longest <= 10 && p.c.length <= 34) out.push("badge");
  if (words <= 12) out.push("echo");
  return out.length ? out : ["editorial"];
}

/** Picks a layout for the nth design, rotating so consecutive designs look different. */
export function pickLayout(p: Phrase, n: number, categoryId?: string): LayoutId {
  const ok = layoutsFor(p, categoryId);
  for (let i = 0; i < LAYOUTS.length; i++) {
    const l = LAYOUTS[(n + i) % LAYOUTS.length];
    if (ok.includes(l)) return l;
  }
  return ok[0];
}

/** Top of the artwork in layout units; everything above is trimmed off the print file. */
const TOP = 140;

/**
 * The print file as SVG. Without `canvas` it is trimmed to the artwork (handy for previews).
 * With `canvas` (the print area's pixel size) it has the print area's shape, with the
 * artwork centred across at up to `maxWidth` of its width, starting `top` of the way down
 * and ending above `bottom`, because Printful stretches a file to fill the print area.
 * Fonts are named by family; logos use "asset:" links the renderer fills in.
 */
export function designSvg(input: {
  phrase: Phrase;
  layout: LayoutId;
  ink: Ink;
  category: string;
  serial: number;
  canvas?: { width: number; height: number };
  maxWidth?: number;
  top?: number;
  bottom?: number;
  /** Where short art sits in the space between top and bottom: 0 = at the top, 0.5 = centred. */
  valign?: number;
}) {
  const { svg, bottom } = RENDER[input.layout]({ p: input.phrase, ink: input.ink, category: input.category, serial: input.serial });
  const artH = Math.ceil(bottom + 60 - TOP);
  const head = (w: number, h: number, vb: string) => `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${w}" height="${h}" viewBox="${vb}">`;
  if (!input.canvas) return { svg: `${head(W, artH, `0 ${TOP} ${W} ${artH}`)}${svg}</svg>`, width: W, height: artH };
  const ch = Math.round((W * input.canvas.height) / input.canvas.width);
  const top = input.top ?? 0.03;
  const s = Math.min(input.maxWidth ?? 0.78, (ch * ((input.bottom ?? 0.93) - top)) / artH);
  const tx = (W - W * s) / 2;
  const free = Math.max(0, ch * ((input.bottom ?? 0.93) - top) - artH * s);
  const ty = ch * top + free * (input.valign ?? 0) - TOP * s;
  return { svg: `${head(W, ch, `0 0 ${W} ${ch}`)}<g transform="translate(${r1(tx)} ${r1(ty)}) scale(${s.toFixed(4)})">${svg}</g></svg>`, width: W, height: ch };
}
