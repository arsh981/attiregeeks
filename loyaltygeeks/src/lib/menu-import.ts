/**
 * Turning a menu from Clover, or a file exported from another app (Square, Shopify, Toast, a
 * spreadsheet), into our menu items. Pure code: the import page previews with it and the
 * server checks with it again.
 */
import { parseOptions, type ItemOption } from "./menu-options";

export type MenuImportItem = {
  name: string;
  description: string | null;
  priceCents: number;
  category: string | null;
  options: ItemOption[];
  /** False when customers shouldn't be able to order it yet, like an item with no set price. */
  active: boolean;
  /** Things that didn't carry over exactly, for the owner to check. */
  notes: string[];
};
export type MenuImportPlan = { items: MenuImportItem[]; skipped: { name: string; reason: string }[] };

/** Items sent to the server per request. */
export const MENU_IMPORT_BATCH = 100;
const MAX_PRICE_CENTS = 10_000_000;
const MAX_GROUPS = 20;
const MAX_CHOICES = 50;
const NO_PRICE = "No set price, so it stays hidden until you add one";

const tidy = (s: unknown, max = 120) => (typeof s === "string" ? s.replace(/\s+/g, " ").trim().slice(0, max).trim() : "");
const stripHtml = (s: string) =>
  s
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");

/** Choices are edited as text ("Size: Small, Large +2.00"), so names can't hold the characters that separate them. */
function choiceName(raw: unknown): string {
  return tidy(raw, 80)
    .replace(/\s*,\s*/g, " / ")
    .replace(/\s*\+\s*/g, " & ")
    .replace(/^[\s&/]+|[\s&/]+$/g, "");
}
const groupName = (raw: unknown) =>
  choiceName(raw)
    .replace(/\s*:\s*/g, " - ")
    .replace(/\(pick one\)/gi, "")
    .replace(/^[\s-]+|[\s-]+$/g, "");

/** "Cheese" and "Cheese" become "Cheese" and "Cheese 2". */
function unique(name: string, used: Set<string>): string {
  let n = name;
  for (let i = 2; used.has(n); i++) n = `${name} ${i}`;
  used.add(n);
  return n;
}

/** Make groups safe to store and edit, dropping what can't be kept. */
export function cleanOptions(groups: ItemOption[], notes: string[] = []): ItemOption[] {
  const out: ItemOption[] = [];
  const usedGroups = new Set<string>();
  for (const g of groups) {
    const usedChoices = new Set<string>();
    const choices: ItemOption["choices"] = [];
    for (const c of g.choices) {
      const name = choiceName(c.name);
      if (!name) continue;
      if (!Number.isInteger(c.priceCents) || c.priceCents < 0 || c.priceCents > MAX_PRICE_CENTS) {
        notes.push(`"${name}" was left out because it lowers the price`);
        continue;
      }
      choices.push({ name: unique(name, usedChoices), priceCents: c.priceCents });
    }
    if (!choices.length) continue;
    if (choices.length > MAX_CHOICES) notes.push(`Only the first ${MAX_CHOICES} choices of "${groupName(g.name)}" were kept`);
    out.push({ name: unique(groupName(g.name) || "Choices", usedGroups), pickOne: g.pickOne === true, choices: choices.slice(0, MAX_CHOICES) });
  }
  if (out.length > MAX_GROUPS) notes.push(`Only the first ${MAX_GROUPS} groups of choices were kept`);
  return out.slice(0, MAX_GROUPS);
}

/** An item is only sold when it costs something: its own price, or a size the customer must pick. */
export const hasPrice = (i: Pick<MenuImportItem, "priceCents" | "options">) =>
  i.priceCents > 0 || i.options.some((g) => g.pickOne && g.choices.every((c) => c.priceCents > 0));

/** Check an item that came from the browser. Null when it can't be saved. */
export function cleanImportItem(raw: MenuImportItem): MenuImportItem | null {
  const name = tidy(raw?.name);
  if (!name || !Number.isInteger(raw.priceCents) || raw.priceCents < 0 || raw.priceCents > MAX_PRICE_CENTS) return null;
  const options = cleanOptions(
    (Array.isArray(raw.options) ? raw.options : []).filter((g) => g && Array.isArray(g.choices)).map((g) => ({ ...g, choices: g.choices.filter(Boolean) })),
  );
  const item = {
    name,
    description: tidy(raw.description, 500) || null,
    priceCents: raw.priceCents,
    category: tidy(raw.category, 80) || null,
    options,
    notes: [],
  };
  return { ...item, active: raw.active === true && hasPrice(item) };
}

const key = (s: string | null | undefined) => (s ?? "").toLowerCase().replace(/\s+/g, " ").trim();
export const itemKey = (name: string, category: string | null | undefined) => `${key(name)}\n${key(category)}`;

/** The same item twice can't be told apart on the menu, so only the first is kept. */
function withoutRepeats(items: MenuImportItem[], skipped: MenuImportPlan["skipped"]): MenuImportItem[] {
  const seen = new Set<string>();
  return items.filter((i) => {
    const k = itemKey(i.name, i.category);
    if (seen.has(k)) {
      skipped.push({ name: i.name, reason: "Listed twice with the same name and category" });
      return false;
    }
    seen.add(k);
    return true;
  });
}

export type ExistingItem = { id: string; name: string; category: string | null };

/**
 * Which item already on the menu each imported one is, or null when it's new. Same name and
 * category first; then the name alone, if only one item on each side has it (it was moved to
 * another category here).
 */
export function matchExisting(items: Pick<MenuImportItem, "name" | "category">[], existing: ExistingItem[]): (string | null)[] {
  const exact = new Map(existing.map((e) => [itemKey(e.name, e.category), e.id]));
  const countBy = (names: string[]) => names.reduce((m, n) => m.set(n, (m.get(n) ?? 0) + 1), new Map<string, number>());
  const here = countBy(existing.map((e) => key(e.name)));
  const incoming = countBy(items.map((i) => key(i.name)));
  const byName = new Map(existing.map((e) => [key(e.name), e.id]));
  return items.map((i) => {
    const n = key(i.name);
    return exact.get(itemKey(i.name, i.category)) ?? (here.get(n) === 1 && incoming.get(n) === 1 ? byName.get(n)! : null);
  });
}

// ---------- Clover ----------

type Elements<T> = { elements?: T[] } | null;
type CloverModifierGroup = {
  name?: string;
  minRequired?: number | null;
  maxAllowed?: number | null;
  modifiers?: Elements<{ name?: string; price?: number | null; available?: boolean; deleted?: boolean }>;
};
/** The parts of a Clover inventory item we read. Prices are in cents. */
export type CloverItem = {
  name?: string;
  description?: string | null;
  price?: number | null;
  /** FIXED, VARIABLE (typed in at the register) or PER_UNIT (by weight). */
  priceType?: string;
  hidden?: boolean;
  available?: boolean;
  deleted?: boolean;
  categories?: Elements<{ name?: string; sortOrder?: number | null }>;
  modifierGroups?: Elements<CloverModifierGroup>;
};

export function planCloverMenu(raw: CloverItem[]): MenuImportPlan {
  const skipped: MenuImportPlan["skipped"] = [];
  const order = new Map<string, number>();
  const items: MenuImportItem[] = [];
  for (const r of raw) {
    if (r.deleted) continue;
    const name = tidy(r.name);
    if (!name) {
      skipped.push({ name: "Unnamed item", reason: "No name" });
      continue;
    }
    const notes: string[] = [];
    const cats = (r.categories?.elements ?? []).filter((c) => tidy(c.name)).sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
    const category = cats.length ? tidy(cats[0].name, 80) : null;
    if (category && !order.has(category)) order.set(category, cats[0].sortOrder ?? 0);
    if (cats.length > 1) notes.push(`Also in ${cats.slice(1).map((c) => tidy(c.name)).join(", ")} on Clover. Items here have one category`);

    const groups = (r.modifierGroups?.elements ?? []).map((g): ItemOption => {
      const min = g.minRequired ?? 0;
      const max = g.maxAllowed ?? 0; // 0 or missing: no limit
      const choices = (g.modifiers?.elements ?? [])
        .filter((m) => !m.deleted && m.available !== false)
        .map((m) => ({ name: m.name ?? "", priceCents: m.price ?? 0 }));
      const pickOne = min >= 1 && max === 1;
      if (choices.length && !pickOne) {
        const label = groupName(g.name) || "Choices";
        if (min >= 1) notes.push(`"${label}" must be chosen on Clover, but is optional here`);
        if (max >= 1 && max < choices.length) notes.push(`"${label}" allows up to ${max} on Clover, but has no limit here`);
      }
      return { name: g.name ?? "", pickOne, choices };
    });
    const options = cleanOptions(groups, notes);

    const open = !!r.priceType && r.priceType !== "FIXED";
    const priceCents = open ? 0 : Math.max(0, r.price ?? 0);
    const priced = !open && hasPrice({ priceCents, options });
    const shown = !r.hidden && r.available !== false;
    if (!priced) notes.unshift(r.priceType === "PER_UNIT" ? "Sold by weight or unit on Clover, so it stays hidden until you set a price" : NO_PRICE);
    else if (!shown) notes.unshift("Hidden or sold out on Clover, so it's hidden here too");
    items.push({ name, description: tidy(r.description, 500) || null, priceCents, category, options, active: priced && shown, notes });
  }
  const rank = (i: MenuImportItem) => (i.category ? order.get(i.category)! : Infinity);
  items.sort((a, b) => (rank(a) === rank(b) ? 0 : rank(a) - rank(b)) || key(a.category).localeCompare(key(b.category)) || a.name.localeCompare(b.name));
  return { items: withoutRepeats(items, skipped), skipped };
}

// ---------- Files from other apps ----------

export const MENU_FIELDS = [
  { key: "name", label: "Item name" },
  { key: "price", label: "Price" },
  { key: "category", label: "Category" },
  { key: "description", label: "Description" },
  { key: "size", label: "Size or variation" },
  { key: "choices", label: "Choices" },
  { key: "hidden", label: "Hidden or archived" },
  { key: "group", label: "Item ID (same for every size)" },
] as const;
export type MenuField = (typeof MENU_FIELDS)[number]["key"];
export type MenuMapping = Partial<Record<MenuField, number>>;

/** Tried in order, so exact headers win over loose ones. */
const HEADERS: [MenuField, RegExp][] = [
  ["name", /^(item|product|dish|menu item) ?(name|title)$|^(name|title)$/],
  ["price", /^((variant|base|regular|sale|unit|item|selling) )?price( (cad|usd|inr))?$/],
  ["category", /^(menu )?categor(y|ies)( name)?$|^item category$|^menu groups?( s)?$|^menu section$|^section$/],
  ["category", /^(product )?type$|^reporting category$/],
  ["category", /^product category$/],
  ["description", /^((item|product) )?description$|^body( html)?$|^details$/],
  ["size", /^variation( name)?$|^variant( name| title)?$|^option ?1 value$|^size( name)?$|^portion$/],
  ["choices", /^choices|^options$|^extras$/],
  ["hidden", /^hidden|^archived$|^status$/],
  ["group", /^(url )?handle$|^reference handle$|^item id$/],
  ["name", /^(item|product|dish)$/],
  ["price", /^(amount|cost to customer)$|^price /],
];
const cleanHeader = (h: string) => h.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

export function guessMenuMapping(headers: string[]): MenuMapping {
  const clean = headers.map(cleanHeader);
  const map: MenuMapping = {};
  const used = new Set<number>();
  for (const [field, re] of HEADERS) {
    if (map[field] !== undefined) continue;
    const i = clean.findIndex((h, n) => !used.has(n) && re.test(h) && !/^price (type|unit)$/.test(h));
    if (i >= 0) {
      map[field] = i;
      used.add(i);
    }
  }
  return map;
}

/** Exports often start with a title or date; the header is the early row that looks most like one. */
export function findMenuHeader(rows: string[][]): number {
  const scores = rows.slice(0, 10).map((r) => Object.keys(guessMenuMapping(r)).length);
  return Math.max(0, scores.indexOf(Math.max(...scores)));
}

/** Cents. Null when there is no fixed price ("", "Variable"); undefined when it can't be read. */
export function parseMenuPrice(raw: string): number | null | undefined {
  let v = raw.replace(/(cad|usd|inr|rs\.?|ca|us)/gi, "").replace(/[$₹€£\s]/g, "");
  if (!v || /^(variable|open|market|mp|n\/a|-)$/i.test(v)) return null;
  v = /^\d+,\d{1,2}$/.test(v) ? v.replace(",", ".") : v.replace(/,(?=\d{2,3}(\D|$))/g, "");
  if (!/^\d*\.?\d+$|^\d+\.$/.test(v)) return undefined;
  const c = Math.round(Number(v) * 100);
  return c <= MAX_PRICE_CENTS ? c : undefined;
}

/** What apps call the only version of an item that has no sizes. */
const DEFAULT_SIZE = /^(regular|default( title)?|standard|normal)?$/i;

export function planMenuFile(headers: string[], data: string[][], map: MenuMapping): MenuImportPlan {
  const at = (r: string[], f: MenuField) => (map[f] === undefined ? "" : (r[map[f]] ?? "").trim());
  const clean = headers.map(cleanHeader);
  // Shopify splits "Large / Oat" over up to three columns.
  const shopify = map.size !== undefined && /^option ?1 value$/.test(clean[map.size] ?? "");
  const moreSizes = shopify ? clean.flatMap((h, i) => (/^option ?[23] value$/.test(h) ? [i] : [])) : [];
  // Toast lists modifiers and menus in the same file as the items.
  const kind = clean.indexOf("entity type");
  // Square has one column per modifier set, with Y when the item uses it, but not what's in the set.
  const modifierSets = headers.flatMap((h, i) => {
    const m = /^modifier set\s*-\s*(.+)$/i.exec(h.trim());
    return m ? [{ i, name: m[1].trim() }] : [];
  });

  const skipped: MenuImportPlan["skipped"] = [];
  const groups = new Map<string, string[][]>();
  for (const r of data) {
    if (kind >= 0 && /modifier|group|option|^menu$/i.test(r[kind] ?? "") && !/item/i.test(r[kind] ?? "")) continue;
    const id = at(r, "group");
    const name = tidy(at(r, "name"));
    // Only the first row of a Shopify product has its name.
    if (!name && !(id && groups.has(`id ${id}`))) {
      if (r.some((c) => c.trim())) skipped.push({ name: "Unnamed item", reason: "No name" });
      continue;
    }
    const k = id ? `id ${id}` : itemKey(name, at(r, "category"));
    const rows = groups.get(k);
    if (rows) rows.push(r);
    else groups.set(k, [r]);
  }

  const items: MenuImportItem[] = [];
  for (const rows of groups.values()) {
    const first = rows[0];
    const name = tidy(at(first, "name"));
    const notes: string[] = [];
    let unreadable = "";
    let sizes = rows.flatMap((r) => {
      const size = choiceName([at(r, "size"), ...moreSizes.map((i) => (r[i] ?? "").trim())].filter(Boolean).join(" / "));
      const raw = at(r, "price");
      if (r !== first && !size && !raw) return []; // extra photo rows
      const cents = parseMenuPrice(raw);
      if (cents === undefined) unreadable ||= raw;
      return [{ size, cents }];
    });
    if (unreadable) {
      skipped.push({ name, reason: `Price "${unreadable.slice(0, 20)}" isn't a number` });
      continue;
    }
    const named = new Set(sizes.map((s) => s.size));
    if (sizes.length > 1 && named.size < sizes.length) {
      // Repeated rows for one size (or no sizes at all): the first one counts.
      const seen = new Set<string>();
      sizes = sizes.filter((s) => !seen.has(s.size) && seen.add(s.size));
      if (rows.length > 1) notes.push("Listed more than once in the file. The first price was used");
    }
    const priced = sizes.filter((s): s is { size: string; cents: number } => s.cents !== null);
    if (priced.length && priced.length < sizes.length) notes.push("Sizes with no price were left out");
    const base = priced.length ? Math.min(...priced.map((s) => s.cents)) : 0;

    const options: ItemOption[] = [];
    if (priced.length > 1) {
      options.push({ name: shopify ? "Option" : "Size", pickOne: true, choices: priced.map((s) => ({ name: s.size || "Regular", priceCents: s.cents - base })) });
    } else if (priced.length === 1 && !DEFAULT_SIZE.test(priced[0].size)) {
      notes.push(`Only one size in the file: ${priced[0].size}`);
    }
    if (at(first, "choices")) {
      try {
        options.push(...parseOptions(at(first, "choices")));
      } catch (e) {
        notes.push(`Choices were left out: ${e instanceof Error ? e.message : "couldn't be read"}`);
      }
    }
    const sets = modifierSets.filter((m) => rows.some((r) => /^y(es)?$/i.test((r[m.i] ?? "").trim()))).map((m) => m.name);
    if (sets.length) notes.push(`The file doesn't list the choices in ${sets.join(", ")}. Add them by hand`);

    const cleaned = cleanOptions(options, notes);
    const ok = hasPrice({ priceCents: base, options: cleaned });
    const hidden = /^(y|yes|true|1|x|hidden|archived|draft|inactive|unlisted)$/i.test(at(first, "hidden"));
    if (!ok) notes.unshift(NO_PRICE);
    else if (hidden) notes.unshift("Hidden in the file, so it's hidden here too");
    // "Drinks > Hot, Specials" becomes "Hot": the first category, at its most exact.
    const category = tidy((at(first, "category").split(/[,;|]/)[0] ?? "").split(">").pop(), 80) || null;
    items.push({
      name,
      description: tidy(stripHtml(at(first, "description")), 500) || null,
      priceCents: base,
      category,
      options: cleaned,
      active: ok && !hidden,
      notes,
    });
  }
  return { items: withoutRepeats(items, skipped), skipped };
}

/** A starter file for owners whose app can't export one. */
export const MENU_TEMPLATE = [
  "Name,Category,Price,Description,Size,Choices",
  'Iced latte,Drinks,5.25,Double shot over ice,Small,"Extras: Oat milk +0.75, Extra shot +1.00"',
  "Iced latte,Drinks,6.25,,Large,",
  "Butter chicken,Mains,17.95,With rice,,",
].join("\r\n");
