/** Currency LoyaltyGeeks charges for its plans. Separate from each business's own currency setting. */
export const PLAN_CURRENCY = "cad";

/** LoyaltyGeeks subscription plans. Prices are in PLAN_CURRENCY, per location per month. */
export const PLANS = {
  starter: {
    name: "Starter",
    priceCents: 7900,
    blurb: "Loyalty and online ordering for a single shop.",
    features: ["Loyalty points & rewards", "Online ordering", "Google & Apple Wallet cards", "Customer list (CRM)"],
  },
  growth: {
    name: "Growth",
    priceCents: 19900,
    blurb: "Bring customers back with campaigns and AI review replies.",
    features: ["Everything in Starter", "Email & SMS campaigns", "AI replies to reviews", "Segments & automations"],
  },
  pro: {
    name: "Pro",
    priceCents: 29900,
    blurb: "For busy and multi-location businesses.",
    features: ["Everything in Growth", "Multi-location reporting", "Franchise controls", "Priority support"],
  },
} as const;

export type PlanId = keyof typeof PLANS;
export const PLAN_IDS = Object.keys(PLANS) as PlanId[];

export function isPlanId(v: unknown): v is PlanId {
  return typeof v === "string" && v in PLANS;
}

/** Stripe price lookup key for a plan. Includes the currency so a price in another currency is never reused. */
export const planLookupKey = (p: PlanId) => `lg_${p}_monthly_${PLAN_CURRENCY}`;

/** The plan a Stripe lookup key belongs to, or null. Older USD keys had no currency at the end. */
export function planFromLookupKey(key: string | null | undefined): PlanId | null {
  const id = key?.match(/^lg_([a-z]+)_monthly(?:_[a-z]{3})?$/)?.[1];
  return isPlanId(id) ? id : null;
}

/** "$79 CAD". The currency is always shown, since a business may use a different one itself. */
export const formatPlanPrice = (cents: number) => `$${(cents / 100).toFixed(cents % 100 ? 2 : 0)} ${PLAN_CURRENCY.toUpperCase()}`;

/** Stripe subscription statuses that keep the business's access on. */
export function statusGivesAccess(status: string | null | undefined) {
  return status === "active" || status === "trialing" || status === "past_due";
}
