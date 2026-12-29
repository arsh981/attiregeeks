/**
 * Choices on a menu item (size, extras). Owners type one group per line:
 *   Size (pick one): Small, Medium +2.00, Large +4.00
 *   Extras: Cheese +1.50, Bacon +2.00
 * "(pick one)" means the customer must choose exactly one; otherwise they can take any number, or none.
 */

export type ItemOption = { name: string; pickOne: boolean; choices: { name: string; priceCents: number }[] };
export type Choice = { group: string; choice: string };

const PICK_ONE = /\s*\(pick one\)\s*$/i;

export function parseOptions(text: string): ItemOption[] {
  const groups: ItemOption[] = [];
  for (const line of text.split("\n").map((l) => l.trim()).filter(Boolean)) {
    const colon = line.indexOf(":");
    const head = line.slice(0, colon).trim();
    const name = head.replace(PICK_ONE, "").trim();
    if (colon < 0 || !name) throw new Error(`Choices line "${line}" should look like: Size (pick one): Small, Large +2.00`);
    const choices = line
      .slice(colon + 1)
      .split(",")
      .map((c) => c.trim())
      .filter(Boolean)
      .map((c) => {
        const m = /^(.*?)\s*\+\s*[$₹]?(\d+(?:\.\d{1,2})?)$/.exec(c);
        if (!m && c.includes("+")) throw new Error(`"${c}" has a price we can't read. Write it like: Cheese +1.50`);
        const choice = m ? m[1].trim() : c;
        if (!choice) throw new Error(`"${c}" needs a name before its price`);
        return { name: choice, priceCents: m ? Math.round(Number(m[2]) * 100) : 0 };
      });
    if (!choices.length) throw new Error(`Add at least one choice after "${name}:"`);
    if (new Set(choices.map((c) => c.name)).size !== choices.length) throw new Error(`"${name}" has the same choice twice`);
    if (groups.some((g) => g.name === name)) throw new Error(`"${name}" is there twice`);
    groups.push({ name, pickOne: PICK_ONE.test(head), choices });
  }
  if (groups.length > 20 || groups.some((g) => g.choices.length > 50)) throw new Error("That's too many choices for one item");
  return groups;
}

export function formatOptions(options: ItemOption[]): string {
  return options
    .map((g) => `${g.name}${g.pickOne ? " (pick one)" : ""}: ${g.choices.map((c) => c.name + (c.priceCents ? ` +${(c.priceCents / 100).toFixed(2)}` : "")).join(", ")}`)
    .join("\n");
}

/** Check a customer's choices against the item. Returns the extra cost and a label like "Large, Cheese". */
export function priceChoices(options: ItemOption[], picked: Choice[]): { extraCents: number; label: string | null } {
  let extraCents = 0;
  let matched = 0;
  const names: string[] = [];
  for (const g of options) {
    const mine = new Set(picked.filter((p) => p.group === g.name).map((p) => p.choice));
    if (g.pickOne && mine.size !== 1) throw new Error(`Choose one: ${g.name}`);
    for (const c of g.choices) {
      if (!mine.has(c.name)) continue;
      matched++;
      extraCents += c.priceCents;
      names.push(c.name);
    }
  }
  // The menu changed since the page was opened, or a choice was sent twice.
  if (matched !== picked.length) throw new Error("The menu just changed. Please refresh the page and choose again");
  return { extraCents, label: names.join(", ") || null };
}
