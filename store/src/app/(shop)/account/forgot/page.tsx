import Link from "next/link";
import { AuthForm } from "@/components/auth-form";
import { forgotAction } from "../actions";
import { AccountShell } from "../shell";

export const metadata = { title: "Reset your password", robots: { index: false } };

export default function Forgot() {
  return (
    <AccountShell title="Reset your password">
      <p className="mb-5 text-center text-white/75">We&apos;ll email you a link to choose a new password.</p>
      <AuthForm action={forgotAction} submit="Send reset link">
        <input name="email" type="email" required autoComplete="email" placeholder="Email" aria-label="Email" className="field-dark" />
      </AuthForm>
      <p className="mt-6 text-center text-sm">
        <Link href="/account/login" className="text-white/70 underline underline-offset-4 hover:text-white">
          Back to log in
        </Link>
      </p>
    </AccountShell>
  );
}
