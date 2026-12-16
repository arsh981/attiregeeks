"use server";

import { and, eq, or } from "drizzle-orm";
import { redirect } from "next/navigation";
import { db, schema } from "@/db";
import { assertLocationAccess } from "@/lib/auth";
import { back, cents, errMsg, optStr, str } from "@/lib/forms";
import { normalizeEmail, normalizePhone } from "@/lib/loyalty";
import { recordInStoreSale, redeemRewardInStore } from "@/server/orders";
import { scannerAuth } from "./auth";

/** Find a customer by phone or email when there's no card to scan. */
export async function lookupCustomer(fd: FormData) {
  const auth = await scannerAuth("/scanner");
  const q = str(fd, "q");
  const phone = q.includes("@") ? null : normalizePhone(q);
  const email = q.includes("@") ? normalizeEmail(q) : null;
  const matchers = [];
  if (phone) matchers.push(eq(schema.customers.phone, phone));
  if (email) matchers.push(eq(schema.customers.email, email));
  if (!matchers.length) back("/scanner", "Enter a phone number or email", "error");
  const [c] = await db
    .select({ id: schema.customers.id })
    .from(schema.customers)
    .where(and(eq(schema.customers.orgId, auth.org.id), or(...matchers)))
    .limit(1);
  if (!c) back("/scanner", "No customer with that phone or email", "error");
  redirect(`/scanner/c/${c.id}`);
}

/** Staff add a purchase: points for the amount (plus any tier bonus). */
export async function addPurchase(fd: FormData) {
  const id = str(fd, "id");
  const here = `/scanner/c/${id}`;
  const auth = await scannerAuth(here);
  const locationId = str(fd, "locationId");
  let msg = "";
  try {
    assertLocationAccess(auth, locationId);
    const r = await recordInStoreSale({ orgId: auth.org.id, locationId, amountCents: cents(fd, "amount") ?? 0, customer: { id } });
    msg = `+${r.points} points added`;
  } catch (e) {
    back(here, errMsg(e), "error");
  }
  back(here, msg);
}

/** Staff redeem a reward (from the rewards menu, or the standard money-off reward). */
export async function redeem(fd: FormData) {
  const id = str(fd, "id");
  const here = `/scanner/c/${id}`;
  const auth = await scannerAuth(here);
  const locationId = str(fd, "locationId");
  try {
    assertLocationAccess(auth, locationId);
    await redeemRewardInStore({ orgId: auth.org.id, locationId, customerId: id, rewardId: optStr(fd, "rewardId") });
  } catch (e) {
    back(here, errMsg(e), "error");
  }
  back(here, `${str(fd, "label") || "Reward"} redeemed`);
}
