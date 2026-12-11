import Link from "next/link";
import { AuthForm } from "@/components/auth-form";
import { resetAction } from "../actions";
import { AccountShell } from "../shell";

export const metadata = { title: "Choose a new password", robots: { index: false } };

export default async function Reset({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token } = await searchParams;
  return (
    <AccountShell title="Choose a new password">
      {token ? (
        <AuthForm action={resetAction} submit="Save password">
          <input type="hidden" name="token" value={token} />
          <input name="password" type="password" required minLength={8} autoComplete="new-password" placeholder="New password (8+ characters)" aria-label="New password" className="field-dark" />
          <input name="confirm" type="password" required minLength={8} autoComplete="new-password" placeholder="Type it again" aria-label="Confirm new password" className="field-dark" />
        </AuthForm>
      ) : (
        <p className="text-center text-white/75">
          This link is missing its code.{" "}
          <Link href="/account/forgot" className="text-neon-sky underline">
            Ask for a new one
          </Link>
          .
        </p>
      )}
    </AccountShell>
  );
}
