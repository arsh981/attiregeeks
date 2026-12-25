"use server";

import { redirect } from "next/navigation";
import { getAuth } from "@/lib/auth";
import { back, errMsg, str } from "@/lib/forms";
import { isPlanId } from "@/lib/plans";
import { billingPortalUrl, choosePlan } from "@/server/billing";
import { ownerOf } from "@/server/platform";

/** Billing must work after a trial ends, so check owner role without requiring access. */
async function requireOwner() {
  const auth = await getAuth();
  if (!auth) redirect("/login");
  if (auth.role !== "owner") back("/dashboard", "Only the owner can manage billing", "error");
  if (auth.org.suspendedAt) redirect("/expired");
  return auth;
}

export async function choosePlanAction(fd: FormData) {
  const auth = await requireOwner();
  if (auth.org.freeViaClover) back("/dashboard/billing", "LoyaltyGeeks is free for your business because you joined through Clover", "msg");
  const plan = str(fd, "plan");
  if (!isPlanId(plan)) back("/dashboard/billing", "Pick a plan", "error");
  // Receipts go to the business's owner, also when a platform admin picks the plan for them.
  const email = (auth.viaAdmin && (await ownerOf(auth.org.id))?.email) || auth.user.email;
  let url = "";
  try {
    url = await choosePlan(auth.org, plan, email);
  } catch (e) {
    back("/dashboard/billing", errMsg(e), "error");
  }
  redirect(url);
}

export async function openPortalAction() {
  const auth = await requireOwner();
  let url = "";
  try {
    url = await billingPortalUrl(auth.org);
  } catch (e) {
    back("/dashboard/billing", errMsg(e), "error");
  }
  redirect(url);
}
