import Link from "next/link";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { Logo } from "@/components/icons";
import { PendingButton } from "@/components/pending-button";
import { getAuth } from "@/lib/auth";
import { BusinessMenu } from "@/components/business-menu";
import { listMyBusinesses } from "@/server/team";
import { isScannerApp } from "@/lib/scanner-app";
import { logout } from "../(auth)/actions";

async function Message() {
  const auth = await getAuth();
  if (!auth) redirect("/login");
  if (auth.access) redirect("/dashboard");
  const suspended = auth.org.suspendedAt !== null;
  // The phone app can't sell or link to plans (app store rules).
  const app = await isScannerApp();
  const businesses = await listMyBusinesses(auth.user.id);
  return (
    <>
      <h1 className="mt-8 text-2xl font-bold tracking-tight">{suspended ? "Account paused" : "Your free trial has ended"}</h1>
      <p className="mt-2 text-slate-500">
        {suspended
          ? `${auth.org.name} is paused right now. Your data is safe.`
          : `Thanks for trying LoyaltyGeeks with ${auth.org.name}. Your data is safe and your account is ready to pick up where you left off.`}{" "}
        {suspended || auth.role !== "owner"
          ? `Contact ${suspended ? "us" : "the owner"} to ${suspended ? "turn it back on" : "keep going"}.`
          : app
            ? "The scanner is off until the account is active again."
            : "Choose a plan to keep going."}
      </p>
      {!suspended && !app && auth.role === "owner" && (
        <Link
          href="/dashboard/billing"
          className="bg-brand-600 mt-6 inline-flex rounded-xl px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700"
        >
          See plans
        </Link>
      )}
      {businesses.length > 1 && (
        <div className="mt-6">
          <p className="mb-2 text-sm text-slate-500">Or work in another of your businesses:</p>
          <BusinessMenu businesses={businesses} currentId={auth.org.id} />
        </div>
      )}
      <form action={logout} className="mt-4">
        <PendingButton className="rounded-xl px-4 py-2 text-sm font-semibold text-slate-600 ring-1 ring-slate-300 hover:bg-slate-50">Log out</PendingButton>
      </form>
    </>
  );
}

export default function ExpiredPage() {
  return (
    <div className="bg-dots flex min-h-screen items-center justify-center p-6">
      <div className="w-full max-w-md rounded-3xl bg-white p-8 text-center shadow-card ring-1 ring-slate-900/5">
        <Logo className="justify-center" />
        <Suspense fallback={<div className="h-40" />}>
          <Message />
        </Suspense>
      </div>
    </div>
  );
}
