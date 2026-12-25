import "server-only";
import type Stripe from "stripe";
import { eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import type { Brand } from "@/lib/brand";
import { cartDiscountCents, unitDiscountCents } from "@/lib/discount";
import { formatMoney, toCents } from "@/lib/money";
import { absoluteUrl } from "@/lib/storefront";
import { apparelShipping } from "@/lib/shipping-zones";
import { manualShippingCents, storeCurrency } from "./config";
import { checkCode, DiscountError } from "./discounts";
import { printfulEnabled, shippingRates } from "./printful";
import { stripe } from "./stripe";

export const cartSchema = z
  .array(z.object({ variantId: z.string().min(1).max(64), quantity: z.number().int().min(1).max(20) }))
  .min(1, "Your cart is empty")
  .max(50);
export type CartLine = z.infer<typeof cartSchema>[number];

/** 144 random bits, URL-safe. */
export function randomToken() {
  const b = crypto.getRandomValues(new Uint8Array(18));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export class CheckoutError extends Error {}

/** Look up every cart line in the database so prices always come from us, never the browser. */
export async function priceCart(lines: CartLine[], brands: Brand[]) {
  const merged = new Map<string, number>();
  for (const l of lines) merged.set(l.variantId, Math.min(20, (merged.get(l.variantId) ?? 0) + l.quantity));
  const ids = [...merged.keys()];
  const rows = await db
    .select({ variant: schema.variants, product: schema.products })
    .from(schema.variants)
    .innerJoin(schema.products, eq(schema.products.id, schema.variants.productId))
    .where(inArray(schema.variants.id, ids));
  const byId = new Map(rows.map((r) => [r.variant.id, r]));
  const priced = ids.map((id) => {
    const row = byId.get(id);
    if (!row || !row.product.visible || !row.variant.available || !brands.includes(row.product.brand)) {
      throw new CheckoutError("Something in your cart is no longer available. Please remove it and try again.");
    }
    if (row.product.fulfillment === "printful" && !row.variant.printfulVariantId) {
      throw new CheckoutError(`${row.product.title} can't be ordered right now.`);
    }
    return { ...row, quantity: merged.get(id)!, unitPriceCents: row.variant.priceCents };
  });
  const subtotalCents = priced.reduce((s, l) => s + l.unitPriceCents * l.quantity, 0);
  return {
    lines: priced,
    subtotalCents,
    hasPrintful: priced.some((l) => l.product.fulfillment === "printful"),
    hasManual: priced.some((l) => l.product.fulfillment === "manual"),
  };
}
export type PricedCart = Awaited<ReturnType<typeof priceCart>>;

export type ShippingOption = {
  printfulMethod: string | null;
  name: string;
  cents: number;
  minDays?: number;
  maxDays?: number;
};

/** Shipping choices for a country: Printful's live rates for apparel plus the flat hand-ship rate. */
export async function shippingOptions(cart: PricedCart, country: string, state?: string | null): Promise<ShippingOption[]> {
  const manual = cart.hasManual ? manualShippingCents(country) : 0;
  if (!cart.hasPrintful) return [{ printfulMethod: null, name: "Standard shipping", cents: manual }];
  if (process.env.SHIPPING_RATES === "flat") {
    // Optional: the flat prices the Shopify store charged (lib/shipping-zones.ts).
    return apparelShipping(country).map((r) => ({ printfulMethod: r.method, name: r.name, cents: r.cents + manual, minDays: r.minDays, maxDays: r.maxDays }));
  }
  if (!printfulEnabled()) throw new CheckoutError("Shipping can't be calculated right now. Please try again later.");
  const currency = storeCurrency();
  let rates;
  try {
    rates = await shippingRates({
      country,
      state,
      currency,
      items: cart.lines
        .filter((l) => l.product.fulfillment === "printful")
        .map((l) => ({ variantId: l.variant.printfulVariantId!, quantity: l.quantity })),
    });
  } catch (e) {
    console.error("Printful shipping rates failed", e);
    throw new CheckoutError("We couldn't get shipping prices for that address. Check the country and state, then try again.");
  }
  const options = rates
    .filter((r) => r.currency?.toLowerCase() === currency && toCents(r.rate) !== null)
    .slice(0, 5)
    .map((r) => ({
      printfulMethod: r.id,
      name: r.name.replace(/\s*\(.*\)\s*$/, "") || r.id,
      cents: toCents(r.rate)! + manual,
      minDays: r.minDeliveryDays,
      maxDays: r.maxDeliveryDays,
    }));
  if (!options.length) throw new CheckoutError("We can't ship these items to that country yet.");
  // The owner charges a standard rate: Printful sometimes quotes $0 "Free Shipping", which isn't offered.
  const paid = options.filter((o) => o.cents > manual);
  if (paid.length) return paid;
  // Printful only quoted free shipping: fall back to the Shopify store's standard price for that country.
  return apparelShipping(country).map((r) => ({ printfulMethod: r.method, name: r.name, cents: r.cents + manual, minDays: r.minDays, maxDays: r.maxDays }));
}

/** Turn the cart into a pending order and a Stripe Checkout page. Returns the URL to send the customer to. */
export async function startCheckout(input: {
  lines: CartLine[];
  country: string;
  state?: string | null;
  brand: Brand;
  brands: Brand[];
  origin: string; // e.g. https://attiregeeks.com, so the customer comes back to the same site
  customer?: { id: string; email: string; name: string | null; stripeCustomerId: string | null } | null;
  /** Ticked "email me a reminder" on the cart page. */
  remindMe?: boolean;
  discountCode?: string | null;
}) {
  const country = input.country.toUpperCase();
  if (!/^[A-Z]{2}$/.test(country)) throw new CheckoutError("Choose the country you're shipping to.");
  const state = input.state?.trim().toUpperCase() || null;
  if (["US", "CA", "AU"].includes(country) && !state) throw new CheckoutError("Choose your state or province.");

  const cart = await priceCart(input.lines, input.brands);
  const discount = input.discountCode ? await checkCode(input.discountCode, input.customer) : null;
  if (discount && cart.subtotalCents < discount.minCents) {
    throw new DiscountError(`That discount code needs a subtotal of ${formatMoney(discount.minCents, storeCurrency())} or more.`);
  }
  const percent = discount?.percent ?? 0;
  const discountCents = cartDiscountCents(cart.lines.map((l) => ({ priceCents: l.unitPriceCents, quantity: l.quantity })), percent);
  const options = await shippingOptions(cart, country, state);
  const currency = storeCurrency();
  const token = randomToken();

  // D1 has no multi-statement transactions; an order left without items is
  // harmless because it never gets a payment page.
  const [order] = await db
    .insert(schema.orders)
    .values({
      token,
      brand: input.brand,
      customerId: input.customer?.id ?? null,
      shippingCountry: country,
      shippingState: state,
      currency,
      subtotalCents: cart.subtotalCents,
      discountCode: discount?.code ?? null,
      discountPercent: percent,
      discountCents,
      totalCents: cart.subtotalCents - discountCents,
      manualShippingCents: cart.hasManual ? manualShippingCents(country) : 0,
    })
    .returning();
  await db.insert(schema.orderItems).values(
    cart.lines.map((l) => ({
      orderNumber: order.number,
      variantId: l.variant.id,
      fulfillment: l.product.fulfillment,
      productTitle: l.product.title,
      variantTitle: l.variant.title,
      imageUrl: l.variant.imageUrl ?? l.product.images[0] ?? null,
      quantity: l.quantity,
      unitPriceCents: l.unitPriceCents,
    })),
  );

  const origin = input.origin.replace(/\/$/, "");
  const stripeCustomer = input.customer ? await stripeCustomerFor(input.customer) : null;
  const params: Stripe.Checkout.SessionCreateParams = {
      mode: "payment",
      line_items: cart.lines.map((l) => {
        const listed = l.variant.imageUrl ?? l.product.images[0];
        const details = [l.variant.title !== "Default Title" ? l.variant.title : "", percent ? `${percent}% off` : ""].filter(Boolean).join(" · ");
        const image = listed ? absoluteUrl(listed, origin) : undefined;
        return {
          quantity: l.quantity,
          price_data: {
            currency,
            // Taken off each item here: the store's restricted Stripe key can't create Stripe coupons.
            unit_amount: l.unitPriceCents - unitDiscountCents(l.unitPriceCents, percent),
            product_data: {
              name: l.product.title,
              ...(details ? { description: details } : {}),
              ...(image?.startsWith("https://") ? { images: [image] } : {}),
            },
          },
        };
      }),
      shipping_address_collection: { allowed_countries: [country as never] },
      shipping_options: options.map((o) => ({
        shipping_rate_data: {
          type: "fixed_amount",
          display_name: o.name,
          fixed_amount: { amount: o.cents, currency },
          metadata: { printfulMethod: o.printfulMethod ?? "" },
          ...(o.minDays && o.maxDays
            ? {
                delivery_estimate: {
                  minimum: { unit: "business_day", value: o.minDays },
                  maximum: { unit: "business_day", value: o.maxDays },
                },
              }
            : {}),
        },
      })),
      phone_number_collection: { enabled: true },
      // Signed-in shoppers: Stripe fills in their email and remembers their address for next time.
      ...(stripeCustomer ? { customer: stripeCustomer, customer_update: { shipping: "auto", name: "auto" } } : {}),
      ...(process.env.STRIPE_ADAPTIVE_PRICING === "0" ? {} : { adaptive_pricing: { enabled: true } }),
      success_url: `${origin}/orders/${token}?paid=1`,
      cancel_url: `${origin}/cart`,
      client_reference_id: String(order.number),
      metadata: { orderNumber: String(order.number), ...(input.remindMe ? { remindMe: "yes" } : {}) },
      payment_intent_data: { metadata: { orderNumber: String(order.number) }, description: `Order #${order.number}` },
      expires_at: Math.floor(Date.now() / 1000) + 60 * 60,
  };
  // Abandoned checkouts: Stripe gives a link that reopens the same checkout, which the reminder email uses
  // (see server/reminders.ts). Stripe's own consent box isn't offered to Canadian accounts, so consent comes
  // from the cart page's checkbox, the account page or the newsletter.
  const reminders = { after_expiration: { recovery: { enabled: true } } };
  let session: Stripe.Checkout.Session;
  try {
    session = await stripe().checkout.sessions.create(
      process.env.CHECKOUT_REMINDERS === "off" ? params : { ...params, ...reminders },
      { idempotencyKey: `checkout-${order.token}` },
    );
  } catch (e) {
    // If Stripe refuses the reminder settings for this account, still let the customer pay.
    if (process.env.CHECKOUT_REMINDERS === "off" || (e as { type?: string }).type !== "StripeInvalidRequestError") throw e;
    console.error("Checkout without reminder settings:", (e as Error).message);
    session = await stripe().checkout.sessions.create(params, { idempotencyKey: `checkout-plain-${order.token}` });
  }
  await db.update(schema.orders).set({ stripeSessionId: session.id }).where(eq(schema.orders.number, order.number));
  if (!session.url) throw new Error("Stripe didn't return a checkout link");
  return session.url;
}

/** The Stripe customer for a store account, created on their first signed-in checkout. */
async function stripeCustomerFor(c: { id: string; email: string; name: string | null; stripeCustomerId: string | null }) {
  if (c.stripeCustomerId) return c.stripeCustomerId;
  try {
    const sc = await stripe().customers.create({ email: c.email, name: c.name ?? undefined, metadata: { storeCustomerId: c.id } }, { idempotencyKey: `customer-${c.id}` });
    await db.update(schema.customers).set({ stripeCustomerId: sc.id }).where(eq(schema.customers.id, c.id));
    return sc.id;
  } catch (e) {
    console.error("Couldn't create Stripe customer; checking out as a guest", e);
    return null;
  }
}
