/** Size finder maths: a body score from height and weight, nudged by shape, mapped onto the sizes a product has. */

export const SIZE_ORDER = ["XXS", "XS", "S", "M", "L", "XL", "2XL", "3XL", "4XL", "5XL"];

export type Body = {
  sex: "female" | "male";
  heightCm: number;
  weightKg: number;
  chest?: -1 | 0 | 1;
  stomach?: -1 | 0 | 1;
  hips?: -1 | 0 | 1;
};

const norm = (s: string) => s.trim().toUpperCase().replace(/^XXL$/, "2XL").replace(/^XXXL$/, "3XL");

/** The product's sizes in S, M, L order, or null if they aren't letter sizes. */
export function letterSizes(values: string[]) {
  const known = values.filter((v) => SIZE_ORDER.includes(norm(v)));
  if (known.length < 2) return null;
  return [...known].sort((a, b) => SIZE_ORDER.indexOf(norm(a)) - SIZE_ORDER.indexOf(norm(b)));
}

/** Position on the XS…5XL scale (as a number, 3 = M). */
export function sizeScore(b: Body) {
  const male = b.sex === "male";
  // Weight carries most of it; height adds a little for length.
  const mass = b.weightKg + (b.heightCm - (male ? 175 : 163)) * 0.35;
  const steps = male ? [58, 67, 78, 90, 102, 114, 126, 138] : [48, 56, 65, 75, 86, 97, 108, 119];
  let score = steps.findIndex((t) => mass < t);
  if (score === -1) score = steps.length;
  score += 1; // steps[0] is the top of XS
  score += 0.5 * ((b.chest ?? 0) + (b.stomach ?? 0)) + (male ? 0.25 : 0.5) * (b.hips ?? 0);
  return score;
}

/** The best of the product's sizes for this body. */
export function recommendSize(b: Body, sizes: string[]) {
  const ordered = letterSizes(sizes);
  if (!ordered) return null;
  const target = sizeScore(b);
  let best = ordered[0];
  for (const s of ordered) if (Math.abs(SIZE_ORDER.indexOf(norm(s)) - target) < Math.abs(SIZE_ORDER.indexOf(norm(best)) - target)) best = s;
  // Ties round up: a little room is better than too tight.
  const up = ordered.find((s) => SIZE_ORDER.indexOf(norm(s)) === Math.ceil(target));
  if (Number.isInteger(target - 0.5) && up) best = up;
  return best;
}
