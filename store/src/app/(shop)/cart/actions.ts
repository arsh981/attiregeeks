"use server";

import { cartSchema, CheckoutError, startCheckout } from "@/server/checkout";
import { checkCode, DiscountError } from "@/server/discounts";
import { getSite } from "@/server/site";
import { currentCustomer } from "@/lib/customer-auth";

export async function checkoutAction(input: { lines: unknown; country: string; state: string | null; remindMe?: boolean; discountCode?: string | null }) {
  const parsed = cartSchema.safeParse(input.lines);
  if (!parsed.success) return { error: "Your cart is empty or out of date. Please refresh and try again." };
  const site = await getSite();
  try {
    const url = await startCheckout({
      lines: parsed.data,
      country: input.country,
      state: input.state,
      brand: site.brand,
      brands: site.brands,
      origin: site.origin,
      customer: await currentCustomer(),
      remindMe: input.remindMe === true,
      discountCode: typeof input.discountCode === "string" ? input.discountCode : null,
    });
    return { url };
  } catch (e) {
    if (e instanceof DiscountError) return { error: e.message, badCode: true };
    if (e instanceof CheckoutError) return { error: e.message };
    console.error("Checkout failed", e);
    return { error: "Checkout isn't working right now. Please try again in a few minutes." };
  }
}

/** Check a code for the cart, so the shopper sees the discount before paying. Checkout checks it again. */
export async function checkCodeAction(code: unknown): Promise<{ code: string; percent: number; minCents: number } | { error: string }> {
  try {
    return await checkCode(String(code ?? ""), await currentCustomer());
  } catch (e) {
    if (e instanceof DiscountError) return { error: e.message };
    console.error("Discount code check failed", e);
    return { error: "We couldn't check that code. Please try again." };
  }
}
