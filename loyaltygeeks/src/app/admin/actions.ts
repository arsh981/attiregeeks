"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { clearCurrentBusiness, requirePlatformAdmin, setCurrentBusiness } from "@/lib/auth";
import { back, errMsg, int, str } from "@/lib/forms";
import {
  addPlatformAdmin,
  adminCreateBusiness,
  adminSetupLink,
  deleteBusiness,
  listBusinesses,
  restoreBusiness,
  removePlatformAdmin,
  createSetupLink,
  extendTrial,
  ownerOf,
  setFullAccess,
  setSuspended,
  setTrialEnd,
} from "@/server/platform";
import { listMyBusinesses } from "@/server/team";
import { isUuid } from "@/server/wallet";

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
  back("/admin?view=all", `${name} was deleted. You can restore it for 1 month.`);
}

export async function restoreBusinessAction(fd: FormData) {
  await requirePlatformAdmin();
  let name = "";
  try {
    name = (await restoreBusiness(str(fd, "orgId"))).name;
  } catch (e) {
    back("/admin", errMsg(e), "error");
  }
  revalidatePath("/admin");
  back("/admin?view=all", `${name} is back`);
}

/** Open a business's own dashboard with the same control as its owner. */
export async function openBusinessAction(fd: FormData) {
  await requirePlatformAdmin();
  const orgId = str(fd, "orgId");
  if (!isUuid(orgId) || !(await listBusinesses(orgId)).length) back("/admin", "That business no longer exists", "error");
  await setCurrentBusiness(orgId);
  redirect("/dashboard");
}

/** Back from a business's dashboard to the admin's own. */
export async function leaveBusinessAction() {
  const auth = await requirePlatformAdmin();
  // Pick their own business rather than clearing the choice, so a tab still open on the other
  // business notices the switch (see BusinessGuard) instead of saving into the wrong one.
  const [own] = await listMyBusinesses(auth.user.id);
  if (own) await setCurrentBusiness(own.id);
  else await clearCurrentBusiness();
  redirect(auth.viaAdmin ? `/admin/reports/${auth.org.id}` : "/admin");
}
