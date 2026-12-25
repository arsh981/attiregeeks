import { slugify } from "./money";

export type ProductPhoto = { src: string; colour: string | null; view: string | null };

const VIEWS = /[-_](front|back|left|right|label|detail)(?:[-_.]|$)/gi;

/**
 * Every photo of a product, labelled with its colour and side where we can tell.
 * A colour's own photo is known from its variant; the others are matched by file name
 * ("…-heather-red-back-…"), longest colour first so "Heather Red" isn't read as "Red".
 */
export function labelPhotos(images: string[], fronts: { colour: string; front: string }[]): ProductPhoto[] {
  const byLength = [...fronts].sort((a, b) => b.colour.length - a.colour.length);
  const all = [...new Set([...images, ...fronts.map((f) => f.front)])];
  return all.map((src) => {
    const file = (src.split(/[?#]/)[0].split("/").pop() ?? "").toLowerCase();
    const colour =
      fronts.find((f) => f.front === src)?.colour ??
      byLength.find((f) => slugify(f.colour) && new RegExp(`(^|[-_])${slugify(f.colour)}([-_.]|$)`).test(file))?.colour ??
      null;
    // The side is the last one named: "…-tee-black-front-<id>.jpg".
    const view = [...file.matchAll(VIEWS)].pop()?.[1] ?? null;
    return { src, colour, view };
  });
}
