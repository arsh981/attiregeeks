import Link from "next/link";
import { redirect } from "next/navigation";
import { AuthForm, GoogleButton } from "@/components/auth-form";
import { currentCustomer, safeNext } from "@/lib/customer-auth";
import { googleEnabled } from "@/server/google-auth";
import { signInAction } from "../actions";
import { AccountShell, Or } from "../shell";

export const metadata = { title: "Log in", robots: { index: false } };

const ERRORS: Record<string, string> = {
  google: "Google sign-in didn't finish. Please try again.",
  "google-off": "Google sign-in isn't switched on yet. Please use your email and password.",
};

export default async function Login({ searchParams }: { searchParams: Promise<{ next?: string; error?: string }> }) {
  const { next, error } = await searchParams;
  const to = safeNext(next);
  if (await currentCustomer()) redirect(to);
  return (
    <AccountShell title="Log in">
      {error && ERRORS[error] && <p className="mb-4 text-sm text-rose-300">{ERRORS[error]}</p>}
      {googleEnabled() && (
        <>
          <GoogleButton next={to} />
          <Or />
        </>
      )}
      <AuthForm action={signInAction} submit="Log in">
        <input type="hidden" name="next" value={to} />
        <input name="email" type="email" required autoComplete="email" placeholder="Email" aria-label="Email" className="field-dark" />
        <input name="password" type="password" required autoComplete="current-password" placeholder="Password" aria-label="Password" className="field-dark" />
        <Link href="/account/forgot" className="self-end text-sm text-white/70 underline underline-offset-4 hover:text-white">
          Forgot your password?
        </Link>
      </AuthForm>
      <p className="mt-6 text-center text-sm text-white/70">
        New here?{" "}
        <Link href="/account/register" className="font-semibold text-neon-sky underline underline-offset-4">
          Create an account
        </Link>
      </p>
    </AccountShell>
  );
}
