"use server";

import { and, eq, isNull, or } from "drizzle-orm";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db, schema } from "@/db";
import { normalizeEmail, normalizePhone } from "@/lib/loyalty";
import { applyPoints, upsertCustomer } from "@/server/customers";
import { findReferrer, recordReferral } from "@/server/extras";
import { deliveryConfigured, sendMessage } from "@/server/messaging";
import { findStore } from "@/server/queries";
import { cardPath, cardUrl } from "@/server/wallet";

const JoinInput = z.object({
  orgSlug: z.string().min(1),
  name: z.string().trim().min(1, "Enter your name").max(80),
  phone: z.string().trim().max(30).optional(),
  email: z.union([z.email("Check your email address"), z.literal("")]).optional(),
  birthday: z.union([z.iso.date(), z.literal("")]).optional(),
  optIn: z.boolean(),
  // Member number of the friend whose link they used.
  ref: z.string().max(20).optional(),
  // Store whose link or QR code they used.
  store: z.string().max(200).optional(),
});

export type JoinState = { error?: string; sent?: "sms" | "email" | "none" };

/**
 * Customer signs up for rewards from the store page. New members go straight to their card.
 * Someone already on file only gets the link sent to the phone/email we have, so typing in
 * another person's number never shows their card.
 */
export async function joinRewards(_prev: JoinState, fd: FormData): Promise<JoinState> {
  const parsed = JoinInput.safeParse({
    orgSlug: fd.get("orgSlug"),
    name: fd.get("name"),
    phone: fd.get("phone") || undefined,
    email: fd.get("email") || "",
    birthday: fd.get("birthday") || "",
    optIn: fd.get("optIn") === "on",
    ref: fd.get("ref") || undefined,
    store: fd.get("store") || undefined,
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check your details" };
  const input = parsed.data;
  const phone = normalizePhone(input.phone);
  const email = normalizeEmail(input.email);
  if (!phone && !email) return { error: "Enter a phone number or email so we can find your card" };

  const [org] = await db.select().from(schema.organizations).where(and(eq(schema.organizations.slug, input.orgSlug), isNull(schema.organizations.deletedAt)));
  if (!org) return { error: "This store wasn't found" };

  const matchers = [];
  if (phone) matchers.push(eq(schema.customers.phone, phone));
  if (email) matchers.push(eq(schema.customers.email, email));
  const [existing] = await db
    .select()
    .from(schema.customers)
    .where(and(eq(schema.customers.orgId, org.id), or(...matchers)))
    .limit(1);

  if (existing) {
    const day = new Date().toISOString().slice(0, 10);
    const body = `Here's your ${org.name} rewards card: ${cardUrl(existing.id)}`;
    // Prefer the channel the person just typed, and only send to what's already on file.
    // Only claim a message went out when that channel is actually set up.
    const can = deliveryConfigured();
    if (can.sms && phone && existing.phone === phone) {
      await sendMessage({ orgId: org.id, customerId: existing.id, channel: "sms", to: phone, body, dedupeKey: `card-link:sms:${existing.id}:${day}` });
      return { sent: "sms" };
    }
    if (can.email && email && existing.email === email) {
      await sendMessage({
        orgId: org.id,
        customerId: existing.id,
        channel: "email",
        to: email,
        subject: `Your ${org.name} rewards card`,
        body,
        dedupeKey: `card-link:email:${existing.id}:${day}`,
      });
      return { sent: "email" };
    }
    return { sent: "none" };
  }

  const customer = await upsertCustomer(db, org.id, {
    name: input.name,
    phone,
    email,
    birthday: input.birthday || null,
    marketingOptIn: input.optIn,
    selfOptIn: input.optIn,
    homeLocationId: (await findStore(org.id, input.store))?.id,
  });
  const referrerId = await findReferrer(org.id, input.ref);
  if (referrerId) await recordReferral(org.id, referrerId, customer.id);
  // Welcome points for new members (only when the program has a join bonus).
  if (org.joinBonusPoints > 0 && customer.lifetimePoints === 0) {
    await db.transaction((tx) =>
      applyPoints(tx, { orgId: org.id, customerId: customer.id, points: org.joinBonusPoints, type: "bonus", note: "Welcome bonus for joining" }),
    );
  }
  redirect(`${cardPath(customer.id)}&joined=1`);
}
