"use server";

import { and, eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db, schema } from "@/db";
import { errMsg } from "@/lib/forms";
import { placeOrder } from "@/server/orders";

const OrderInput = z.object({
  orgSlug: z.string(),
  locationSlug: z.string(),
  items: z.array(z.object({ menuItemId: z.uuid(), quantity: z.number().int().min(1).max(50) })).min(1).max(50),
  name: z.string().trim().min(1, "Enter your name").max(80),
  phone: z.string().trim().max(30).optional(),
  email: z.union([z.email("Check your email address"), z.literal("")]).optional(),
  birthday: z.string().optional(),
  optIn: z.boolean(),
  redeemReward: z.boolean(),
  notes: z.string().max(300).optional(),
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
      redeemReward: fd.get("redeemReward") === "on",
      notes: fd.get("notes") || undefined,
    });
    if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check your details" };
    const d = parsed.data;
    if (!d.phone && !d.email) return { error: "Enter a phone number or email so we can save your points" };

    const [row] = await db
      .select({ org: schema.organizations, loc: schema.locations })
      .from(schema.locations)
      .innerJoin(schema.organizations, eq(schema.organizations.id, schema.locations.orgId))
      .where(and(eq(schema.organizations.slug, d.orgSlug), eq(schema.locations.slug, d.locationSlug)));
    if (!row) return { error: "Store not found" };

    const order = await placeOrder({
      orgId: row.org.id,
      locationId: row.loc.id,
      channel: "online",
      items: d.items,
      customer: { name: d.name, phone: d.phone, email: d.email || null, birthday: d.birthday || null, marketingOptIn: d.optIn },
      redeemReward: d.redeemReward,
      notes: d.notes,
    });
    path = `/s/${row.org.slug}/order/${order.id}`;
  } catch (e) {
    return { error: errMsg(e) };
  }
  redirect(path);
}
