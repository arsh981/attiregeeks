/**
 * Renders sample print files for the design bot, to check how layouts look.
 *   npx tsx scripts/design-samples.ts <outDir> [category] [count] [startIndex]
 */
import { readFile, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { initWasm, Resvg } from "@resvg/resvg-wasm";
import { CATEGORIES } from "../src/lib/design/categories";
import { designSvg, pickLayout } from "../src/lib/design/layouts";
import { PHRASES } from "../src/lib/design/phrases";
import { renderDesignPng } from "../src/lib/design/render";

async function main() {
  const [out = "design-samples", only, countArg = "6", startArg = "0"] = process.argv.slice(2);
  await mkdir(out, { recursive: true });
  await initWasm(await readFile(path.join("node_modules/@resvg/resvg-wasm/index_bg.wasm")));
  const load = async (p: string) => new Uint8Array(await readFile(path.join("public", p)));
  for (const cat of CATEGORIES) {
    if (only && only !== "all" && only !== cat.id) continue;
    const list = PHRASES[cat.id].slice(Number(startArg), Number(startArg) + Number(countArg));
    for (const [i, phrase] of list.entries()) {
      const n = Number(startArg) + i;
      const layout = (process.env.LAYOUT as never) || pickLayout(phrase, n, cat.id);
      for (const [shade, ink] of [["dark", cat.onDark], ["light", cat.onLight]] as const) {
        const { svg } = designSvg({ phrase, layout, ink, category: cat.label, serial: n + 1 });
        const png = await renderDesignPng(svg, { Resvg: Resvg as never, load, width: 900 });
        await writeFile(path.join(out, `${process.env.LAYOUT ?? ""}${cat.id}-${String(n).padStart(3, "0")}-${layout}-${shade}.png`), png);
      }
    }
  }
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
