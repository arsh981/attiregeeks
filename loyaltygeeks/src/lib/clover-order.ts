import { formatMoney } from "./loyalty";

/** Turns an online order into a Clover order (no database or network). */

type OrderForClover = {
  number: number;
  fulfillment: string;
  paymentStatus: string;
  subtotalCents: number;
  discountCents: number;
  taxCents: number;
  deliveryFeeCents: number;
  tipCents: number;
  totalCents: number;
  pickupName: string | null;
  notes: string | null;
};
type Line = { name: string; choices: string | null; unitPriceCents: number; quantity: number };

const FIRST_LINE = "LoyaltyGeeks online order #";

/** What must be collected at the register: nothing when it was paid online. */
export const dueOnClover = (o: Pick<OrderForClover, "paymentStatus" | "totalCents">) => (o.paymentStatus === "paid" ? 0 : o.totalCents);

/**
 * The body for Clover's atomic order endpoint.
 * - Choices go in the item's note: Clover doesn't print modifiers that aren't in its inventory.
 * - Orders paid online have no prices, so nobody is charged twice and the till still matches.
 * - Tax is a line of its own with Clover's tax switched off, so the total is what the customer was shown.
 */
export function cloverOrderBody(o: OrderForClover, items: Line[], customerPhone: string | null, currency: string) {
  const paid = o.paymentStatus === "paid";
  const extra = (name: string, cents: number) => (!paid && cents > 0 ? [{ name, price: cents }] : []);
  const note = [
    `${FIRST_LINE}${o.number}`,
    o.fulfillment === "delivery" ? "DELIVERY" : "PICKUP",
    [o.pickupName, customerPhone].filter(Boolean).join(" "),
    paid ? `PAID ONLINE ${formatMoney(o.totalCents, currency)}. Do not charge` : `NOT PAID. Collect ${formatMoney(o.totalCents, currency)}`,
    o.notes?.trim() ? `Note: ${o.notes.trim()}` : "",
  ]
    .filter(Boolean)
    .join("\n");
  return {
    orderCart: {
      title: `Online #${o.number}`,
      note,
      state: "open",
      externalReferenceId: `LG-${o.number}`,
      currency: currency.toUpperCase(),
      taxRemoved: true,
      lineItems: [
        ...items.map((i) => ({
          name: i.quantity > 1 ? `${i.quantity} x ${i.name}` : i.name,
          price: paid ? 0 : i.unitPriceCents * i.quantity,
          ...(i.choices && { note: i.choices }),
        })),
        ...extra("Tax", o.taxCents),
        ...extra("Delivery", o.deliveryFeeCents),
        ...extra("Driver tip", o.tipCents),
      ],
      ...(!paid && o.discountCents > 0 && { discounts: [{ name: "Reward", amount: -o.discountCents }] }),
    },
  };
}

/** Our order number if we put this Clover order there, else null. */
export function ourOrderNumber(o: { externalReferenceId?: string | null; note?: string | null }): number | null {
  const m = /^LG-(\d{1,9})$/.exec(o.externalReferenceId ?? "") ?? new RegExp(`^${FIRST_LINE}(\\d{1,9})\\b`).exec(o.note ?? "");
  return m ? Number(m[1]) : null;
}
