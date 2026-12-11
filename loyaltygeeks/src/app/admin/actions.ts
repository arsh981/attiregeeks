"use server";

import { revalidatePath } from "next/cache";
import { requirePlatformAdmin } from "@/lib/auth";
import { back, errMsg, int, str } from "@/lib/forms";
import {
  adminCreateBusiness,
  createSetupLink,
  extendTrial,
  ownerOf,
  setFullAccess,
  setSuspended,
  setTrialEnd,
} from "@/server/platform";

export type LinkState = { link?: string; email?: string; error?: string; created?: string };

function appUrl() {
  return (process.env.APP_URL ?? "http://localhost:3000").replace(/\/$/, "");
}

function trialDays(fd: FormData): number | null {
  const choice = str(fd, "trial");
  if (choice === "none") return null;
  if (choice === "custom") {
    const n = int(fd, "customDays");
    if (!n) throw new Error("Enter how many days the trial should last");
    return n;
  }
  const n = Number(choice);
  if (!Number.isInteger(n)) throw new Error("Pick a trial length");
  return n;
}

export async function createBusinessAction(_prev: LinkState, fd: FormData): Promise<LinkState> {
  await requirePlatformAdmin();
  try {
    const businessName = str(fd, "businessName");
    const ownerName = str(fd, "ownerName");
    const email = str(fd, "email");
    if (!businessName || !ownerName || !email) throw new Error("Fill in the business name, owner name and email");
    const r = await adminCreateBusiness({
      businessName,
      ownerName,
      email,
      locationName: str(fd, "locationName") || "Main",
      trialDays: trialDays(fd),
    });
    revalidatePath("/admin");
    return { created: r.org.name, email: r.user.email, link: `${appUrl()}/setup/${r.token}` };
  } catch (e) {
    return { error: errMsg(e) };
  }
}

export async function newSetupLinkAction(_prev: LinkState, fd: FormData): Promise<LinkState> {
  await requirePlatformAdmin();
  try {
    const owner = await ownerOf(str(fd, "orgId"));
    if (!owner) throw new Error("This business has no owner");
    const token = await createSetupLink(owner.id);
    return { email: owner.email, link: `${appUrl()}/setup/${token}` };
  } catch (e) {
    return { error: errMsg(e) };
  }
}

export async function updateAccessAction(fd: FormData) {
  await requirePlatformAdmin();
  const orgId = str(fd, "orgId");
  const op = str(fd, "op");
  try {
    if (op === "extend") await extendTrial(orgId, Number(str(fd, "days")));
    else if (op === "end_trial") await setTrialEnd(orgId, 0);
    else if (op === "full") await setFullAccess(orgId);
    else if (op === "suspend") await setSuspended(orgId, true);
    else if (op === "resume") await setSuspended(orgId, false);
    else throw new Error("Unknown action");
  } catch (e) {
    back("/admin", errMsg(e), "error");
  }
  revalidatePath("/admin");
  back("/admin", "Updated");
}
