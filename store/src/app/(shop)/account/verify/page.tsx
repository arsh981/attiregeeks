import Link from "next/link";
import { verifyEmail } from "@/server/accounts";
import { AccountShell } from "../shell";

export const metadata = { title: "Confirm your email", robots: { index: false } };
export const dynamic = "force-dynamic";

export default async function Verify({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token } = await searchParams;
  const ok = token ? await verifyEmail(token) : null;
  return (
    <AccountShell title={ok ? "Email confirmed" : "Link expired"}>
      <p className="text-center text-white/75">
        {ok ? "Thanks! Your past orders with this email now show in your account." : "This link has expired or was already used. You can send a new one from your account page."}
      </p>
      <Link href="/account" className="btn-neon mt-6 block py-3 text-center">
        Go to my account
      </Link>
    </AccountShell>
  );
}
