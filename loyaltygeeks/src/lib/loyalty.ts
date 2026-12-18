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

export type CartLine = { unitPriceCents: number; quantity: number };

export type OrderTotals = {
  subtotalCents: number;
  discountCents: number;
  taxCents: number;
  totalCents: number;
  pointsRedeemed: number;
  pointsEarned: number;
};

/**
 * Price an order. If redeemReward is true and the customer has enough points,
 * one reward is applied (capped at the subtotal). Points are earned on what the
 * customer actually pays before tax.
 */
export function priceOrder(
  lines: CartLine[],
  rules: LoyaltyRules,
  opts: { redeemReward?: boolean; pointsBalance?: number } = {},
): OrderTotals {
  for (const l of lines) {
    if (!Number.isInteger(l.quantity) || l.quantity <= 0) throw new Error("Quantity must be a positive whole number");
    if (!Number.isInteger(l.unitPriceCents) || l.unitPriceCents < 0) throw new Error("Invalid price");
  }
  const subtotalCents = lines.reduce((s, l) => s + l.unitPriceCents * l.quantity, 0);

  let discountCents = 0;
  let pointsRedeemed = 0;
  const balance = opts.pointsBalance ?? 0;
  if (opts.redeemReward && rewardsAvailable(balance, rules.rewardThreshold) >= 1) {
    discountCents = Math.min(rules.rewardValueCents, subtotalCents);
    pointsRedeemed = rules.rewardThreshold;
  }

  const taxable = subtotalCents - discountCents;
  const taxCents = Math.round((taxable * rules.taxRateBps) / 10000);
  const totalCents = taxable + taxCents;
  const pointsEarned = pointsForSpend(taxable, rules.pointsPerDollar);

  return { subtotalCents, discountCents, taxCents, totalCents, pointsRedeemed, pointsEarned };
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

export function slugify(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48) || "store";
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
  if (points <= 0 || !tier || tier.bonusPct <= 0) return points;
  return Math.floor((points * (100 + tier.bonusPct)) / 100);
}
