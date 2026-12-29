"use server";

import { and, eq, isNull } from "drizzle-orm";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db, schema } from "@/db";
import { getAuth } from "@/lib/auth";
import { cleanAddress } from "@/lib/delivery";
import { errMsg } from "@/lib/forms";
import { formatMoney } from "@/lib/loyalty";
import { customerQuote, deliveryOffered } from "@/server/deliveries";
import { placeOrder, setOrderStatus } from "@/server/orders";
import { canTakeCardPayments, createOrderCheckout } from "@/server/payments";

const AddressInput = z.object({
  street: z.string().max(200),
  unit: z.string().max(60),
  city: z.string().max(100),
  region: z.string().max(10),
  postalCode: z.string().max(12),
});
export type AddressFields = z.infer<typeof AddressInput>;

const Cents = z.coerce.number().int().min(0).max(10_000_000);

const OrderInput = z.object({
  orgSlug: z.string(),
  locationSlug: z.string(),
  items: z.array(z.object({ menuItemId: z.uuid(), quantity: z.number().int().min(1).max(50), choices: z.array(z.object({ group: z.string().max(200), choice: z.string().max(200) })).max(200).default([]) })).min(1).max(50),
  name: z.string().trim().min(1, "Enter your name").max(80),
  phone: z.string().trim().max(30).optional(),
  email: z.union([z.email("Check your email address"), z.literal("")]).optional(),
  birthday: z.string().optional(),
  optIn: z.boolean(),
  // "" = no reward, "standard" = the one from Settings, otherwise a rewards menu id.
  reward: z.union([z.literal(""), z.literal("standard"), z.uuid()]),
  notes: z.string().max(300).optional(),
  paymentMethod: z.enum(["pay_at_pickup", "card"]),
  // null = pickup
  delivery: z
    .object({
      address: AddressInput,
      instructions: z.string().trim().max(250),
      /** The fee the customer saw. They're never charged more than this without being asked. */
      shownFeeCents: Cents,
      orderValueCents: Cents,
      tipCents: Cents.max(50_000, "That tip is too large"),
    })
    .nullable(),
});

/** feeCents: the delivery price changed, so show the new one before they try again. */
export type CheckoutState = { error?: string; feeCents?: number };

async function findStore(orgSlug: string, locationSlug: string) {
  const [row] = await db
    .select({ org: schema.organizations, loc: schema.locations })
    .from(schema.locations)
    .innerJoin(schema.organizations, eq(schema.organizations.id, schema.locations.orgId))
    .where(and(eq(schema.organizations.slug, orgSlug), eq(schema.locations.slug, locationSlug), isNull(schema.organizations.deletedAt)));
  return row;
}

/** Test courier keys never bring a real driver, so then only the business's own team may order delivery. */
async function assertDelivers(row: NonNullable<Awaited<ReturnType<typeof findStore>>>) {
  const offered = await deliveryOffered(row.org, row.loc);
  if (offered === "no" || (offered === "test" && !(await getAuth(row.org.id)))) throw new Error("This location doesn't deliver right now");
  return row.loc.delivery!.address.country;
}

export type QuoteResult = { error: string } | { feeCents: number; etaMinutes: number | null };

/** Price of delivery to an address, shown before the customer orders. */
export async function quoteDelivery(orgSlug: string, locationSlug: string, address: AddressFields, orderValueCents: number): Promise<QuoteResult> {
  try {
    const row = await findStore(String(orgSlug), String(locationSlug));
    if (!row) return { error: "Store not found" };
    const country = await assertDelivers(row);
    return await customerQuote(row.org, row.loc, cleanAddress({ ...AddressInput.parse(address), country }), Cents.parse(orderValueCents));
  } catch (e) {
    return { error: e instanceof z.ZodError ? "Check the address" : errMsg(e) };
  }
}

export async function checkout(_prev: CheckoutState, fd: FormData): Promise<CheckoutState> {
  let path = "";
  try {
    const parsed = OrderInput.safeParse({
      orgSlug: fd.get("orgSlug"),
      locationSlug: fd.get("locationSlug"),
      items: JSON.parse(String(fd.get("items") ?? "[]")),
      name: fd.get("name"),
      phone: fd.get("phone") || undefined,
      email: fd.get("email") || "",
      birthday: fd.get("birthday") || undefined,
      optIn: fd.get("optIn") === "on",
      reward: fd.get("reward") ?? "",
      notes: fd.get("notes") || undefined,
      paymentMethod: fd.get("paymentMethod") || "pay_at_pickup",
      delivery: JSON.parse(String(fd.get("delivery") || "null")),
    });
    if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check your details" };
    const d = parsed.data;
    if (!d.phone && !d.email) return { error: "Enter a phone number or email so we can save your points" };

    const row = await findStore(d.orgSlug, d.locationSlug);
    if (!row) return { error: "Store not found" };
    if (d.paymentMethod === "card" && !canTakeCardPayments(row.org)) return { error: "Online payment isn't available right now" };
    if (d.paymentMethod === "pay_at_pickup" && !row.org.allowPayAtPickup && canTakeCardPayments(row.org)) {
      return { error: "Please pay online for this order" };
    }

    let delivery = null;
    if (d.delivery) {
      if (!d.phone) return { error: "The driver needs your phone number" };
      const country = await assertDelivers(row);
      const address = cleanAddress({ ...d.delivery.address, country });
      const { feeCents } = await customerQuote(row.org, row.loc, address, d.delivery.orderValueCents);
      if (feeCents > d.delivery.shownFeeCents) {
        return { error: `Delivery now costs ${formatMoney(feeCents, row.org.currency)}. Press the button again to order at that price`, feeCents };
      }
      delivery = { address: { ...address, instructions: d.delivery.instructions || undefined }, feeCents, tipCents: d.delivery.tipCents };
    }

    const order = await placeOrder({
      orgId: row.org.id,
      locationId: row.loc.id,
      channel: "online",
      items: d.items,
      customer: { name: d.name, phone: d.phone, email: d.email || null, birthday: d.birthday || null, marketingOptIn: d.optIn, selfOptIn: d.optIn },
      redeemReward: d.reward !== "",
      rewardId: d.reward && d.reward !== "standard" ? d.reward : null,
      notes: d.notes,
      paymentMethod: d.paymentMethod,
      delivery,
    });
    path = `/s/${row.org.slug}/order/${order.id}`;
    if (order.paymentStatus === "pending") {
      try {
        path = await createOrderCheckout(order.id);
      } catch (e) {
        // Don't leave a half-made order behind (this also returns any reward used).
        await setOrderStatus(row.org.id, order.id, "cancelled");
        throw e;
      }
    }
  } catch (e) {
    return { error: errMsg(e) };
  }
  redirect(path);
}

/** "Pay now" again from the order page after leaving Stripe Checkout. */
export async function retryPayment(fd: FormData) {
  const orderId = String(fd.get("orderId") ?? "");
  let url = "";
  try {
    url = await createOrderCheckout(orderId);
  } catch {
    redirect(`/s/${String(fd.get("orgSlug") ?? "")}/order/${orderId}?payment=error`);
  }
  redirect(url);
}
