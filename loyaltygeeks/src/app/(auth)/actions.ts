"use server";

import { eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { db, schema } from "@/db";
import { createSession, destroySession, verifyPassword } from "@/lib/auth";
import { back, errMsg, str } from "@/lib/forms";
import { createBusiness } from "@/server/onboarding";
import { SELF_SIGNUP_TRIAL_DAYS, setTrialEnd, redeemSetupToken } from "@/server/platform";

export async function login(fd: FormData) {
  const email = str(fd, "email").toLowerCase();
  const [user] = await db.select().from(schema.users).where(eq(schema.users.email, email));
  if (!user || !(await verifyPassword(str(fd, "password"), user.passwordHash))) {
    back("/login", "Wrong email or password", "error");
  }
  await createSession(user.id);
  redirect("/dashboard");
}

export async function signup(fd: FormData) {
  const password = str(fd, "password");
  let userId = "";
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
  } catch (e) {
    back("/signup", errMsg(e), "error");
  }
  await createSession(userId);
  redirect("/dashboard?msg=Welcome! Add your menu to start taking orders.");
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
    back(`/setup/${encodeURIComponent(token)}`, errMsg(e), "error");
  }
  await createSession(userId);
  redirect("/dashboard?msg=You're all set. Welcome to LoyaltyGeeks!");
}
