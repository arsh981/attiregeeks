"use server";

import { and, eq, isNull } from "drizzle-orm";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db, schema } from "@/db";
import { errMsg } from "@/lib/forms";
import { placeOrder, setOrderStatus } from "@/server/orders";
import { canTakeCardPayments, createOrderCheckout } from "@/server/payments";

const OrderInput = z.object({
  orgSlug: z.string(),
  locationSlug: z.string(),
  items: z.array(z.object({ menuItemId: z.uuid(), quantity: z.number().int().min(1).max(50) })).min(1).max(50),
  name: z.string().trim().min(1, "Enter your name").max(80),
  phone: z.string().trim().max(30).optional(),
  email: z.union([z.email("Check your email address"), z.literal("")]).optional(),
  birthday: z.string().optional(),
  optIn: z.boolean(),
  // "" = no reward, "standard" = the one from Settings, otherwise a rewards menu id.
  reward: z.union([z.literal(""), z.literal("standard"), z.uuid()]),
  notes: z.string().max(300).optional(),
  paymentMethod: z.enum(["pay_at_pickup", "card"]),
});

export type CheckoutState = { error?: string };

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
    });
    if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check your details" };
    const d = parsed.data;
    if (!d.phone && !d.email) return { error: "Enter a phone number or email so we can save your points" };

    const [row] = await db
      .select({ org: schema.organizations, loc: schema.locations })
      .from(schema.locations)
      .innerJoin(schema.organizations, eq(schema.organizations.id, schema.locations.orgId))
      .where(and(eq(schema.organizations.slug, d.orgSlug), eq(schema.locations.slug, d.locationSlug), isNull(schema.organizations.deletedAt)));
    if (!row) return { error: "Store not found" };
    if (d.paymentMethod === "card" && !canTakeCardPayments(row.org)) return { error: "Online payment isn't available right now" };
    if (d.paymentMethod === "pay_at_pickup" && !row.org.allowPayAtPickup && canTakeCardPayments(row.org)) {
      return { error: "Please pay online for this order" };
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
