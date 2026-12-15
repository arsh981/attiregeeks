import Link from "next/link";
import { redirect } from "next/navigation";
import { AuthForm, GoogleButton } from "@/components/auth-form";
import { currentCustomer } from "@/lib/customer-auth";
import { googleEnabled } from "@/server/google-auth";
import { signUpAction } from "../actions";
import { AccountShell, Or } from "../shell";

export const metadata = { title: "Create account", robots: { index: false } };

export default async function Register() {
  if (await currentCustomer()) redirect("/account");
  return (
    <AccountShell title="Create account">
      {googleEnabled() && (
        <>
          <GoogleButton />
          <Or />
        </>
      )}
      <AuthForm action={signUpAction} submit="Create account">
        <input name="name" autoComplete="name" placeholder="First name (optional)" aria-label="First name" className="field-dark" />
        <input name="email" type="email" required autoComplete="email" placeholder="Email" aria-label="Email" className="field-dark" />
        <input name="password" type="password" required minLength={8} autoComplete="new-password" placeholder="Password (8+ characters)" aria-label="Password" className="field-dark" />
        <label className="flex items-start gap-3 text-left text-sm text-white/80">
          <input name="offers" type="checkbox" className="mt-1 h-4 w-4 accent-[#4fc3ff]" />
          <span>Email me new drops, offers and a reminder if I leave something in my cart. Unsubscribe any time.</span>
        </label>
        <input name="company" tabIndex={-1} autoComplete="off" className="hidden" aria-hidden="true" />
      </AuthForm>
      <p className="mt-6 text-center text-sm text-white/70">
        Already have an account?{" "}
        <Link href="/account/login" className="font-semibold text-neon-sky underline underline-offset-4">
          Log in
        </Link>
      </p>
    </AccountShell>
  );
}
