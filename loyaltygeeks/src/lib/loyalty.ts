/** Pure loyalty + pricing rules. No database access here so it is easy to test. */

export type LoyaltyRules = {
  pointsPerDollar: number;
  rewardThreshold: number;
  rewardValueCents: number;
  taxRateBps: number;
};

export function pointsForSpend(spendCents: number, pointsPerDollar: number): number {
  if (spendCents <= 0) return 0;
  return Math.floor((spendCents * pointsPerDollar) / 100);
}

/** How many whole rewards a balance can pay for. */
export function rewardsAvailable(balance: number, threshold: number): number {
  if (threshold <= 0) return 0;
  return Math.floor(Math.max(0, balance) / threshold);
}

export function pointsToNextReward(balance: number, threshold: number): number {
  if (threshold <= 0) return 0;
  const rem = Math.max(0, balance) % threshold;
  return threshold - rem;
}

/** One thing a customer can spend points on. id null = the standard reward from Settings. */
export type RewardOption = { id: string | null; label: string; cost: number; valueCents: number | null };

/** "$5 off", or "$7.50 off" when it isn't a whole amount. */
export function moneyOffLabel(cents: number, currency?: string | null): string {
  const money = formatMoney(cents, currency);
  return `${cents % 100 === 0 ? money.replace(/\.00$/, "") : money} off`;
}

/** The standard reward plus the rewards menu, cheapest first. */
export function rewardOptions(
  org: { rewardThreshold: number; rewardValueCents: number; currency: string },
  menu: { id: string; name: string; pointsCost: number; valueCents: number | null }[],
): RewardOption[] {
  return [
    { id: null, label: moneyOffLabel(org.rewardValueCents, org.currency), cost: org.rewardThreshold, valueCents: org.rewardValueCents },
    ...menu.map((r) => ({ id: r.id, label: r.valueCents == null ? r.name : moneyOffLabel(r.valueCents, org.currency), cost: r.pointsCost, valueCents: r.valueCents })),
  ].sort((a, b) => a.cost - b.cost);
}

/** Most money-off levels a business can set up. */
export const MAX_REWARD_LEVELS = 6;

export type RewardLevel = { points: number; valueCents: number };

/** Check the money-off levels an owner typed in and sort them, lowest first. Blank rows are skipped. */
export function cleanRewardLevels(rows: { points: number | null; valueCents: number | null }[]): RewardLevel[] {
  const levels: RewardLevel[] = [];
  for (const { points, valueCents } of rows) {
    if (points == null && valueCents == null) continue;
    if (!points || points < 1 || points > 100_000_000 || !valueCents || valueCents < 1 || valueCents > 100_000_000) {
      throw new Error("Each reward level needs points and an amount off, both above 0");
    }
    levels.push({ points, valueCents });
  }
  if (!levels.length) throw new Error("Keep at least one reward level");
  levels.sort((a, b) => a.points - b.points);
  for (let i = 1; i < levels.length; i++) {
    if (levels[i].points === levels[i - 1].points) throw new Error("Each reward level needs a different number of points");
    if (levels[i].valueCents <= levels[i - 1].valueCents) throw new Error("Higher reward levels should give more money off");
  }
  return levels;
}

/** Short "next reward" line for cards: the best reward ready now, or how far the first one is. */
export function nextRewardText(balance: number, options: RewardOption[]): string {
  if (options.length === 1) {
    const ready = rewardsAvailable(balance, options[0].cost);
    if (ready > 0) return ready > 1 ? `${ready} rewards ready` : "Reward ready!";
  }
  const best = options.findLast((o) => o.cost <= balance);
  if (best) return `${best.label} ready!`;
  const first = options[0];
  return `${(first.cost - Math.max(0, balance)).toLocaleString("en-US")} pts to ${first.label}`;
}

export type CartLine = { unitPriceCents: number; quantity: number };

export type OrderTotals = {
  subtotalCents: number;
  discountCents: number;
  deliveryFeeCents: number;
  tipCents: number;
  taxCents: number;
  totalCents: number;
  pointsRedeemed: number;
  pointsEarned: number;
};

/**
 * Price an order. If redeemReward is true and the customer has enough points,
 * one reward is applied (capped at the subtotal): opts.reward, or the standard one. Points are earned on what the
 * customer actually pays before tax.
 */
export function priceOrder(
  lines: CartLine[],
  rules: LoyaltyRules,
  opts: {
    redeemReward?: boolean;
    reward?: { cost: number; valueCents: number };
    pointsBalance?: number;
    /** Added after rewards. Taxed like the food; earns no points. */
    deliveryFeeCents?: number;
    /** Driver tip: not taxed, earns no points. */
    tipCents?: number;
  } = {},
): OrderTotals {
  for (const l of lines) {
    if (!Number.isInteger(l.quantity) || l.quantity <= 0) throw new Error("Quantity must be a positive whole number");
    if (!Number.isInteger(l.unitPriceCents) || l.unitPriceCents < 0) throw new Error("Invalid price");
  }
  const subtotalCents = lines.reduce((s, l) => s + l.unitPriceCents * l.quantity, 0);

  let discountCents = 0;
  let pointsRedeemed = 0;
  const balance = opts.pointsBalance ?? 0;
  const reward = opts.reward ?? { cost: rules.rewardThreshold, valueCents: rules.rewardValueCents };
  if (opts.redeemReward && rewardsAvailable(balance, reward.cost) >= 1) {
    discountCents = Math.min(reward.valueCents, subtotalCents);
    pointsRedeemed = reward.cost;
  }

  const taxable = subtotalCents - discountCents;
  const deliveryFeeCents = opts.deliveryFeeCents ?? 0;
  const tipCents = opts.tipCents ?? 0;
  const taxCents = Math.round(((taxable + deliveryFeeCents) * rules.taxRateBps) / 10000);
  const totalCents = taxable + deliveryFeeCents + taxCents + tipCents;
  const pointsEarned = pointsForSpend(taxable, rules.pointsPerDollar);

  return { subtotalCents, discountCents, deliveryFeeCents, tipCents, taxCents, totalCents, pointsRedeemed, pointsEarned };
}

/** Currencies a business can pick in Settings. Codes are stored lowercase (Stripe style). */
export const CURRENCIES = {
  usd: { label: "US dollar (USD)", symbol: "$", locale: "en-US" },
  cad: { label: "Canadian dollar (CAD)", symbol: "$", locale: "en-CA" },
  inr: { label: "Indian rupee (INR)", symbol: "₹", locale: "en-IN" },
} as const;
export type CurrencyCode = keyof typeof CURRENCIES;

export function isCurrency(code: string | null | undefined): code is CurrencyCode {
  return !!code && Object.hasOwn(CURRENCIES, code.toLowerCase());
}

function currencyInfo(code: string | null | undefined) {
  return isCurrency(code) ? CURRENCIES[code.toLowerCase() as CurrencyCode] : CURRENCIES.usd;
}

/** "$", "₹" … for labels like "Price (₹)" or "points per ₹1". */
export function currencySymbol(currency: string | null | undefined = "usd"): string {
  return currencyInfo(currency).symbol;
}

/** Amounts are always stored in the smallest unit (cents / paise). */
export function formatMoney(cents: number, currency: string | null | undefined = "usd"): string {
  const code = isCurrency(currency) ? currency.toUpperCase() : "USD";
  return new Intl.NumberFormat(currencyInfo(currency).locale, { style: "currency", currency: code }).format(cents / 100);
}

export function normalizePhone(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const digits = raw.replace(/[^\d+]/g, "");
  if (!digits) return null;
  if (digits.startsWith("+")) return digits;
  if (digits.length === 10) return `+1${digits}`; // North America default (guess)
  if (digits.length === 11 && digits.startsWith("1")) return `+${digits}`;
  return `+${digits}`;
}

export function normalizeEmail(raw: string | null | undefined): string | null {
  const e = raw?.trim().toLowerCase();
  return e ? e : null;
}

/** Text as it appears in a link: "Joe's Pizza" -> "joe-s-pizza". Empty when it has no letters or numbers. */
export function linkText(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48)
    .replace(/-$/, "");
}

export function slugify(s: string): string {
  return linkText(s) || "store";
}

/** Link name for a location. "Great Choice Meats Burnaby" in the business "Great Choice Meats" is just "burnaby". */
export function locationLink(orgName: string, name: string): string {
  const brand = `${slugify(orgName)}-`;
  const own = slugify(name);
  return own.startsWith(brand) ? own.slice(brand.length) : own;
}

/** True when a link was made from this name ("cafe" or "cafe-2"), not chosen by the owner. */
export function isAutoLink(slug: string, base: string): boolean {
  return slug === base || (slug.startsWith(`${base}-`) && /^\d+$/.test(slug.slice(base.length + 1)));
}

/** Fill {placeholders} in an automation message. Unknown keys are left as-is. */
export function renderTemplate(tpl: string, vars: Record<string, string | number>): string {
  return tpl.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
}

// ---------- VIP tiers ----------

export type Tier = { name: string; minPoints: number; bonusPct: number };

/** Suggested tiers for a new program (by lifetime points earned). */
export const SUGGESTED_TIERS: Tier[] = [
  { name: "Silver", minPoints: 1000, bonusPct: 10 },
  { name: "Gold", minPoints: 5000, bonusPct: 25 },
  { name: "VIP", minPoints: 15000, bonusPct: 50 },
];

/** Drop blank/invalid tiers and sort them from lowest to highest. */
export function cleanTiers(tiers: Tier[] | null | undefined): Tier[] {
  return (tiers ?? [])
    .map((t) => ({
      name: String(t.name ?? "").trim().slice(0, 30),
      minPoints: Math.max(0, Math.floor(Number(t.minPoints) || 0)),
      bonusPct: Math.min(500, Math.max(0, Math.floor(Number(t.bonusPct) || 0))),
    }))
    .filter((t) => t.name)
    .sort((a, b) => a.minPoints - b.minPoints);
}

/** The tier a customer is in, the next one up and how many lifetime points it takes to get there. */
export function tierFor(lifetimePoints: number, tiers: Tier[] | null | undefined) {
  const list = cleanTiers(tiers);
  let tier: Tier | null = null;
  let next: Tier | null = null;
  for (const t of list) {
    if (lifetimePoints >= t.minPoints) tier = t;
    else {
      next = t;
      break;
    }
  }
  return { tier, next, toNext: next ? next.minPoints - Math.max(0, lifetimePoints) : 0 };
}

/** Points after the tier's bonus (e.g. Gold +25%). */
export function withTierBonus(points: number, tier: Tier | null): number {
  return withBonusPct(points, tier?.bonusPct ?? 0);
}

export function withBonusPct(points: number, pct: number): number {
  return points <= 0 || pct <= 0 ? points : Math.floor((points * (100 + pct)) / 100);
}
