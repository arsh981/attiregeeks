"use server";

import { eq } from "drizzle-orm";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { db, schema } from "@/db";
import { createSession, destroySession, getAuth, setCurrentBusiness, verifyPassword } from "@/lib/auth";
import { back, errMsg, str } from "@/lib/forms";
import { createBusiness } from "@/server/onboarding";
import { SELF_SIGNUP_TRIAL_DAYS, onlyDeletedBusinesses, setTrialEnd, redeemSetupToken, changeOwnPassword, createPasswordResetLink, recoverAdminLogin } from "@/server/platform";
import { appUrl, sendAccountEmail } from "@/server/messaging";
import { isUuid } from "@/server/wallet";
import { CLOVER_PENDING_COOKIE, openPendingGrant, saveCloverConnection } from "@/server/clover";

export async function login(fd: FormData) {
  const email = str(fd, "email").toLowerCase();
  const [user] = await db.select().from(schema.users).where(eq(schema.users.email, email));
  if (!user || !(await verifyPassword(str(fd, "password"), user.passwordHash))) {
    const n = str(fd, "next");
    back(n ? `/login?next=${encodeURIComponent(n)}` : "/login", "Wrong email or password", "error");
  }
  if (await onlyDeletedBusinesses(user.id)) {
    back("/login", "This business was deleted. Contact us within a month of that to get it back.", "error");
  }
  await createSession(user.id);
  redirect(nextPath(fd));
}

/** Where to go after: only same-app paths (e.g. back to the staff scanner), never another site. */
function nextPath(fd: FormData) {
  const next = str(fd, "next");
  return /^\/(?!\/)[\w\-/]*$/.test(next) ? next : "/dashboard";
}

/** Move to another business this login belongs to. */
export async function switchBusiness(fd: FormData) {
  if (!(await getAuth())) redirect("/login");
  const orgId = str(fd, "orgId");
  const there = isUuid(orgId) ? await getAuth(orgId) : null;
  if (!there) back(nextPath(fd), "You're not on that business's team", "error");
  await setCurrentBusiness(orgId);
  redirect(nextPath(fd));
}

export async function signup(fd: FormData) {
  const password = str(fd, "password");
  let userId = "";
  let cloverConnected = false;
  try {
    if (password.length < 8) throw new Error("Use a password with at least 8 characters");
    const businessName = str(fd, "businessName");
    const email = str(fd, "email");
    if (!businessName || !email || !str(fd, "ownerName")) throw new Error("Fill in every field");
    const r = await createBusiness({
      businessName,
      locationName: str(fd, "locationName") || "Main",
      ownerName: str(fd, "ownerName"),
      email,
      password,
    });
    await setTrialEnd(r.org.id, SELF_SIGNUP_TRIAL_DAYS);
    userId = r.user.id;
    // Came from installing the app in Clover: link that Clover account to the new location.
    const store = await cookies();
    const grant = await openPendingGrant(store.get(CLOVER_PENDING_COOKIE)?.value);
    if (grant) {
      try {
        // Also makes the business free: no trial end, no plan billing.
        await saveCloverConnection({ orgId: r.org.id, locationId: r.loc.id, grant });
        cloverConnected = true;
      } catch (e) {
        console.error("[clover] link after sign-up failed", e);
      }
      store.delete(CLOVER_PENDING_COOKIE);
    }
  } catch (e) {
    back(fd.get("clover") ? "/signup?clover=1" : "/signup", errMsg(e), "error");
  }
  await createSession(userId);
  redirect(
    cloverConnected
      ? "/dashboard/integrations?msg=Welcome! Clover is connected: add the customer to a Clover sale and they earn points when it's paid."
      : "/dashboard?msg=Welcome! Add your menu to start taking orders.",
  );
}

export async function logout() {
  await destroySession();
  redirect("/login");
}

export async function finishSetup(fd: FormData) {
  const token = str(fd, "token");
  let userId = "";
  try {
    userId = await redeemSetupToken(token, str(fd, "password"));
  } catch (e) {
    back(`/setup/${encodeURIComponent(token)}${fd.get("reset") ? "?reset=1" : ""}`, errMsg(e), "error");
  }
  await createSession(userId);
  redirect(fd.get("reset") ? "/dashboard?msg=Password changed." : "/dashboard?msg=You're all set. Welcome to LoyaltyGeeks!");
}

/** Change your own password while logged in. This device stays logged in; all others are logged out. */
export async function changePassword(fd: FormData) {
  const auth = await getAuth();
  if (!auth) redirect("/login?next=/password");
  const next = nextPath(fd);
  try {
    if (str(fd, "password") !== str(fd, "again")) throw new Error("The two new passwords don't match");
    await changeOwnPassword(auth.user.id, str(fd, "current"), str(fd, "password"));
  } catch (e) {
    // Slow down guessing the current password.
    await new Promise((r) => setTimeout(r, 1000));
    back(`/password?next=${encodeURIComponent(next)}`, errMsg(e), "error");
  }
  await createSession(auth.user.id);
  back(next, "Password changed. You're logged out everywhere else");
}

/** "Forgot password": emails a one-time link. Same answer whether or not the email has an account. */
export async function requestPasswordReset(fd: FormData) {
  const email = str(fd, "email").toLowerCase();
  if (!email.includes("@")) back("/forgot", "Enter the email you log in with", "error");
  const link = await createPasswordResetLink(email);
  if (link) {
    await sendAccountEmail(
      link.user.email,
      "Reset your LoyaltyGeeks password",
      `Hi ${link.user.name.split(" ")[0]},\n\nUse this link to choose a new password. It works once and expires in 1 hour:\n${appUrl(`/setup/${link.token}?reset=1`)}\n\nIf you didn't ask for this, you can ignore this email.`,
    );
  }
  redirect("/forgot?sent=1");
}

/** Admin recovery with the ADMIN_RECOVERY_CODE secret: goes straight to "choose a new password". */
export async function recoverWithCode(fd: FormData) {
  const token = await recoverAdminLogin(str(fd, "email"), str(fd, "code"));
  if (!token) {
    // Slow down guessing.
    await new Promise((r) => setTimeout(r, 1500));
    back("/recover", "That email and recovery code don't match", "error");
  }
  redirect(`/setup/${token}?reset=1`);
}
