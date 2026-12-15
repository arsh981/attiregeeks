"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { endCustomerSession, safeNext, startCustomerSession } from "@/lib/customer-auth";
import { AccountError, requestPasswordReset, resetPassword, signInWithPassword, signUp } from "@/server/accounts";

export type FormState = { error?: string; done?: string } | null;

const email = z.string().trim().toLowerCase().email("Please enter a valid email address.").max(200);
const str = (v: FormDataEntryValue | null) => (typeof v === "string" ? v : "");

function message(e: unknown) {
  if (e instanceof AccountError) return e.message;
  console.error("Account action failed", e);
  return "Something went wrong. Please try again.";
}

export async function signInAction(_prev: FormState, form: FormData): Promise<FormState> {
  const parsed = email.safeParse(str(form.get("email")));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  try {
    const c = await signInWithPassword(parsed.data, str(form.get("password")));
    await startCustomerSession(c.id);
  } catch (e) {
    return { error: message(e) };
  }
  redirect(safeNext(form.get("next")));
}

export async function signUpAction(_prev: FormState, form: FormData): Promise<FormState> {
  if (form.get("company")) return null;
  const parsed = email.safeParse(str(form.get("email")));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  try {
    const c = await signUp({ email: parsed.data, password: str(form.get("password")), name: str(form.get("name")).trim().slice(0, 80) || null, marketingOptIn: form.get("offers") === "on" });
    await startCustomerSession(c.id);
  } catch (e) {
    return { error: message(e) };
  }
  redirect("/account?welcome=1");
}

export async function forgotAction(_prev: FormState, form: FormData): Promise<FormState> {
  const parsed = email.safeParse(str(form.get("email")));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  try {
    await requestPasswordReset(parsed.data);
  } catch (e) {
    console.error("Reset email failed", e);
  }
  return { done: "If there's an account with that email, a reset link is on its way. It works for 60 minutes." };
}

export async function resetAction(_prev: FormState, form: FormData): Promise<FormState> {
  const password = str(form.get("password"));
  if (password !== str(form.get("confirm"))) return { error: "The two passwords don't match." };
  try {
    const c = await resetPassword(str(form.get("token")), password);
    await startCustomerSession(c.id);
  } catch (e) {
    return { error: message(e) };
  }
  redirect("/account?reset=1");
}

export async function remindersAction(form: FormData) {
  const { currentCustomer } = await import("@/lib/customer-auth");
  const { db, schema } = await import("@/db");
  const { eq } = await import("drizzle-orm");
  const c = await currentCustomer();
  if (!c) redirect("/account/login");
  const on = form.get("on") === "1";
  await db.update(schema.customers).set({ marketingOptIn: on }).where(eq(schema.customers.id, c.id));
  if (on) await db.delete(schema.emailOptOuts).where(eq(schema.emailOptOuts.email, c.email));
  redirect("/account");
}

export async function signOutAction() {
  await endCustomerSession();
  redirect("/");
}

export async function resendVerifyAction(_prev: FormState): Promise<FormState> {
  const { currentCustomer } = await import("@/lib/customer-auth");
  const { sendVerifyEmail } = await import("@/server/accounts");
  const c = await currentCustomer();
  if (!c) return { error: "Please log in again." };
  if (c.emailVerifiedAt) return { done: "Your email is already confirmed." };
  return (await sendVerifyEmail(c)) ? { done: `Sent! Check ${c.email} for the link.` } : { error: "We couldn't send the email right now. Please try again later." };
}
