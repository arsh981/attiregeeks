/**
 * Printful's size tables sit at the end of each product's description, one in inches and one in cm.
 * The product page shows them in the Size guide panel instead.
 */
export type SizeTable = { columns: string[]; rows: { size: string; values: string[] }[] };
export type SizeGuide = { inches: SizeTable | null; cm: SizeTable | null };

const text = (html: string) =>
  html
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;|\u00a0/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();

/** "SLEEVE CENTER BACK (inches)" -> "Sleeve center back". US, EU and UK stay in capitals. */
function columnName(raw: string) {
  const s = raw.replace(/\s*\((inches|cm)\)\s*$/i, "").toLowerCase();
  // The polo's table only has the letters from Printful's drawing (Port Authority K500).
  const polo: Record<string, string> = { a: "Length", b: "Chest (all around)", c: "Sleeve from center back" };
  if (polo[s]) return polo[s];
  return s.replace(/^./, (c) => c.toUpperCase()).replace(/\b(us|eu|uk)\b/gi, (c) => c.toUpperCase());
}

function parseTable(html: string): SizeTable | null {
  const [head, ...rows] = [...html.matchAll(/<tr\b[\s\S]*?<\/tr>/gi)].map((r) => [...r[0].matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((c) => text(c[1])));
  if (!head || head.length < 2 || !rows.length) return null;
  return {
    columns: head.slice(1).map(columnName),
    rows: rows.map(([size, ...values]) => ({ size, values: values.map((v) => v.replace(/^(\d+)\.0$/, "$1").replace(/(\S)-(?=\d)/g, "$1–")) })),
  };
}

/** Takes the size tables (and their heading) out of a description. */
export function splitSizeGuide(html: string): { html: string; guide: SizeGuide | null } {
  const guide: SizeGuide = { inches: null, cm: null };
  const rest = html.replace(/(?:<div\b[^>]*>\s*)?<table\b[\s\S]*?<\/table>(?:\s*<\/div>)?/gi, (block) => {
    const unit = /\(inches\)/i.test(block) ? "inches" : /\(cm\)/i.test(block) ? "cm" : null;
    const table = unit && !guide[unit] ? parseTable(block) : null;
    if (!unit || !table) return block; // some other table: leave it where it is
    guide[unit] = table;
    return "";
  });
  if (!guide.inches && !guide.cm) return { html, guide: null };
  return {
    html: rest
      .replace(/<strong\b[^>]*>\s*size guide\s*<\/strong>/i, "")
      .replace(/(?:\s*<br\s*\/?>)+\s*<\/p>/gi, "</p>")
      .replace(/<p>\s*<\/p>/gi, "")
      .trim(),
    guide,
  };
}

const key = (s: string) => s.trim().toUpperCase().replace(/^XXL$/, "2XL").replace(/^XXXL$/, "3XL");
export const sameSize = (a: string, b: string) => key(a) === key(b);

/** Only the sizes the product is sold in (all of them if none match). */
export function onlySizes(table: SizeTable, sizes: string[]): SizeTable {
  const rows = table.rows.filter((r) => sizes.some((s) => sameSize(s, r.size)));
  return rows.length ? { ...table, rows } : table;
}

/** How to measure what a table's columns show. */
export function measuringTips(guide: SizeGuide) {
  const table = (guide.inches ?? guide.cm)!;
  const columns = table.columns.map((c) => c.toLowerCase());
  const has = (re: RegExp) => columns.some((c) => re.test(c));
  const tips: [string, string][] = [];
  if (has(/length/) && has(/^(body |shirt )?length/)) tips.push(["Length", "from the top of the shoulder down to the hem."]);
  if (has(/width/)) tips.push(["Width", "straight across the chest just below the armholes, with the garment laid flat."]);
  if (has(/^chest \(all around\)/)) tips.push(["Chest", "all the way around the garment, just below the armholes."]);
  if (has(/^chest$/)) tips.push(["Chest", "around the fullest part of your own chest."]);
  if (has(/^waist/)) tips.push(["Waist", "around the narrowest part of your own waist."]);
  if (has(/^hips/)) tips.push(["Hips", "around the fullest part of your own hips."]);
  if (has(/^sleeve.*center back/)) tips.push(["Sleeve", "from the middle of the back of the neck, over the shoulder, to the end of the sleeve."]);
  else if (has(/^sleeve/)) tips.push(["Sleeve", "from the shoulder seam to the end of the sleeve."]);
  if (has(/circumference/)) tips.push(["Circumference", "the shortest and longest the strap goes around you."]);
  return tips;
}

// ---- Printful's size tables for new products ----

export type PrintfulSizeTable = {
  type: string; // product_measure (the garment), measure_yourself (your body), international
  unit: string;
  measurements?: { type_label: string; values: { size: string; value?: string; min_value?: string; max_value?: string }[] }[];
};

const escapeHtml = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/** The same HTML the older descriptions end with, made from Printful's API. Garment measurements if there are any, else body ones. */
export function sizeGuideHtml(tables: PrintfulSizeTable[]) {
  const out = ["inches", "cm"].flatMap((unit) => {
    const t = ["product_measure", "measure_yourself"].flatMap((type) => tables.filter((x) => x.type === type && x.unit === unit && x.measurements?.length))[0];
    if (!t) return [];
    const columns = t.measurements!;
    const sizes = [...new Set(columns.flatMap((c) => c.values.map((v) => v.size)))];
    const cell = (c: (typeof columns)[number], size: string) => {
      const v = c.values.find((x) => x.size === size);
      return v?.value ?? (v?.min_value && v.max_value ? `${v.min_value}-${v.max_value}` : "");
    };
    const row = (cells: string[]) => `<tr>${cells.map((c) => `<td>${escapeHtml(c)}</td>`).join("")}</tr>`;
    return [`<table><tbody>${row(["", ...columns.map((c) => `${c.type_label} (${unit})`)])}${sizes.map((s) => row([s, ...columns.map((c) => cell(c, s))])).join("")}</tbody></table>`];
  });
  return out.length ? `<p><strong>Size guide</strong></p>${out.join("")}` : "";
}
