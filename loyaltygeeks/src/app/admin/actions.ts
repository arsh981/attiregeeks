"use server";

import { revalidatePath } from "next/cache";
import { requirePlatformAdmin } from "@/lib/auth";
import { back, errMsg, int, str } from "@/lib/forms";
import {
  addPlatformAdmin,
  adminCreateBusiness,
  adminSetupLink,
  deleteBusiness,
  removePlatformAdmin,
  createSetupLink,
  extendTrial,
  ownerOf,
  setFullAccess,
  setSuspended,
  setTrialEnd,
} from "@/server/platform";

export type LinkState = {
  link?: string;
  email?: string;
  error?: string;
  /** name of the business just created */
  created?: string;
  /** success message to show instead of the default heading */
  note?: string;
};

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
    if (!r.token) {
      return { created: r.org.name, email: r.user.email, note: `${r.org.name} is ready. ${r.user.email} already has a login, so it's now in their business menu.` };
    }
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

export async function addAdminAction(_prev: LinkState, fd: FormData): Promise<LinkState> {
  const auth = await requirePlatformAdmin();
  try {
    const email = str(fd, "email");
    if (!email) throw new Error("Enter the new admin's email");
    const r = await addPlatformAdmin({ name: str(fd, "name"), email, addedBy: auth.user.email });
    revalidatePath("/admin");
    return r.token
      ? { note: `${r.email} is now an admin.`, email: r.email, link: `${appUrl()}/setup/${r.token}` }
      : { note: `${r.email} is now an admin. They already have a login, so the Admin link shows up in their dashboard.`, email: r.email };
  } catch (e) {
    return { error: errMsg(e) };
  }
}

export async function adminSetupLinkAction(_prev: LinkState, fd: FormData): Promise<LinkState> {
  await requirePlatformAdmin();
  try {
    const email = str(fd, "email");
    const token = await adminSetupLink(email);
    return { email, link: `${appUrl()}/setup/${token}` };
  } catch (e) {
    return { error: errMsg(e) };
  }
}

export async function removeAdminAction(fd: FormData) {
  const auth = await requirePlatformAdmin();
  try {
    await removePlatformAdmin(str(fd, "email"), auth.user.email);
  } catch (e) {
    back("/admin", errMsg(e), "error");
  }
  revalidatePath("/admin");
  back("/admin", "Admin removed");
}

export async function deleteBusinessAction(fd: FormData) {
  const auth = await requirePlatformAdmin();
  let name = "";
  try {
    name = (await deleteBusiness(str(fd, "orgId"), str(fd, "confirm"), auth.user.email)).name;
  } catch (e) {
    back("/admin?view=all", errMsg(e), "error");
  }
  revalidatePath("/admin");
  back("/admin?view=all", `${name} was deleted`);
}
