/** LoyaltyGeeks subscription plans. Prices are USD per location per month. */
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

/** Stripe price lookup key for a plan. */
export const planLookupKey = (p: PlanId) => `lg_${p}_monthly`;

export const formatUsd = (cents: number) => `$${(cents / 100).toFixed(cents % 100 ? 2 : 0)}`;

/** Stripe subscription statuses that keep the business's access on. */
export function statusGivesAccess(status: string | null | undefined) {
  return status === "active" || status === "trialing" || status === "past_due";
}
