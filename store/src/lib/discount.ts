/** What a percentage takes off one item, in cents. Every total is built from this, so they always agree. */
export const unitDiscountCents = (priceCents: number, percent: number) => Math.round((priceCents * percent) / 100);

/** What a percentage takes off a whole cart. */
export const cartDiscountCents = (lines: { priceCents: number; quantity: number }[], percent: number) =>
  lines.reduce((sum, l) => sum + unitDiscountCents(l.priceCents, percent) * l.quantity, 0);

/** Where the browser keeps the shopper's code until they check out. */
export const CODE_KEY = "ag-discount-code";
/** The link in the email carries the code as ?discount=CODE. */
export const CODE_PARAM = "discount";

/** Codes as people type them: "welcome 7k3q…" and "WELCOME-7K3Q…" are the same. */
export const normalizeCode = (code: string) => code.trim().toUpperCase().replace(/\s+/g, "-").slice(0, 40);
