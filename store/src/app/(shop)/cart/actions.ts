"use server";

import { cartSchema, CheckoutError, startCheckout } from "@/server/checkout";
import { getSite } from "@/server/site";
import { currentCustomer } from "@/lib/customer-auth";

export async function checkoutAction(input: { lines: unknown; country: string; state: string | null; remindMe?: boolean }) {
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
    });
    return { url };
  } catch (e) {
    if (e instanceof CheckoutError) return { error: e.message };
    console.error("Checkout failed", e);
    return { error: "Checkout isn't working right now. Please try again in a few minutes." };
  }
}
