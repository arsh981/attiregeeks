"use server";

import { redirect } from "next/navigation";
import { locationFor, requireStoreAccess } from "@/lib/auth";
import { back, errMsg, str } from "@/lib/forms";
import { refreshStripeStatus, startStripeOnboarding } from "@/server/payments";

const PAGE = "/dashboard/payments";

export async function connectStripe(fd: FormData) {
  const auth = await requireStoreAccess();
  let url = "";
  try {
    url = await startStripeOnboarding(auth.org.name, await locationFor(auth, str(fd, "locationId")), auth.user.email);
  } catch (e) {
    back(PAGE, errMsg(e), "error");
  }
  redirect(url);
}

export async function checkStripe(fd: FormData) {
  const auth = await requireStoreAccess();
  let msg = "";
  try {
    const loc = await locationFor(auth, str(fd, "locationId"));
    msg = (await refreshStripeStatus(loc))
      ? `Card payments are on for ${loc.name}`
      : `Stripe is still reviewing the account of ${loc.name}, or its setup isn't finished`;
  } catch (e) {
    back(PAGE, errMsg(e), "error");
  }
  back(PAGE, msg);
}
