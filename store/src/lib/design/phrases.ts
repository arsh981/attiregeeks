import type { CategoryId } from "./categories";
import type { Phrase } from "./layouts";
import { FAITH } from "./phrases/faith";
import { FUNNY } from "./phrases/funny";
import { GYM } from "./phrases/gym";
import { LOVE } from "./phrases/love";
import { MOTIVATIONAL } from "./phrases/motivational";

type Row = [string, string, string, string?, string?];

const PREFIX: Record<CategoryId, string> = { motivational: "mot", faith: "fai", love: "lov", gym: "gym", funny: "fun" };

/** Rows become phrases with ids from their position ("mot-001"), so lists may only grow at the end. */
function build(cat: CategoryId, rows: Row[]): Phrase[] {
  return rows.map(([h, c, m, a, r], i) => ({ id: `${PREFIX[cat]}-${String(i + 1).padStart(3, "0")}`, h, c, m, ...(a ? { a } : {}), ...(r ? { r } : {}) }));
}

/** The curated library the design bot picks from: about 100 headlines per category, each with its meaning. */
export const PHRASES: Record<CategoryId, Phrase[]> = {
  motivational: build("motivational", MOTIVATIONAL),
  faith: build("faith", FAITH),
  love: build("love", LOVE),
  gym: build("gym", GYM),
  funny: build("funny", FUNNY),
};

export const findPhrase = (id: string) => Object.values(PHRASES).flat().find((p) => p.id === id) ?? null;
