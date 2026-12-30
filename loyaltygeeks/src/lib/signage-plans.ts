/**
 * SignageGeeks prices on the shared AttireGeeks Stripe account. SignageGeeks (arsh981/signage)
 * gives 1 or 5 screens per quantity of these same prices, see wrangler.jsonc there.
 */
const SINGLE = "price_1UlFoqFgyOMhPXlSw2F1HOEk"; // $15 CAD per screen
const PACK = "price_1Umrx3FgyOMhPXlSXTLJYQ97"; // $50 CAD per 5 screens
const OLD_PACK = "price_1UlFpeFgyOMhPXlSgQHwX21S"; // $30 CAD, older subscribers

export const SIGNAGE_PRICES: Record<string, string> = { single: SINGLE, pack5: PACK };

/** SignageGeeks keeps screens on for this many days after each payment. */
export const SIGNAGE_DAYS_PER_PAYMENT = 35;

const ids = new Set([SINGLE, PACK, OLD_PACK]);
export const isSignagePrice = (id: string | null | undefined) => !!id && ids.has(id);
