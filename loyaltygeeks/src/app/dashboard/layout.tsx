import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { getAuth } from "@/lib/auth";
import { AdminBanner } from "@/components/admin-banner";
import { Icon, Wordmark } from "@/components/icons";
import { HUB_URL } from "@/components/hub-bar";
import { BusinessGuard } from "@/components/business-guard";
import { BusinessMenu } from "@/components/business-menu";
import { OrderAlerts } from "@/components/order-alerts";
import { getLocations } from "@/server/queries";
import { listMyBusinesses } from "@/server/team";
import { isScannerApp } from "@/lib/scanner-app";
import { PendingButton } from "@/components/pending-button";
import { lux } from "../lux";
import { logout } from "../(auth)/actions";
import { MobileNav, SideNav, StaticNav } from "./nav";

function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join("");
}

async function Account() {
  const auth = await getAuth();
  if (!auth) return null;
  return (
    <div className="border-t border-white/15 p-4">
      <div className="flex items-center gap-3">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-gold text-sm font-semibold text-plum">
          {initials(auth.user.name) || "?"}
        </span>
        <div className="min-w-0">
          <div className="truncate text-sm font-semibold text-white">{auth.org.name}</div>
          <div className="truncate text-xs capitalize text-[#cdb9d4]">
            {auth.user.name} · {auth.role}
          </div>
        </div>
      </div>
      {auth.isAdmin && (
        <Link
          href="/admin"
          className="mt-3 flex items-center justify-center gap-1 rounded-lg border border-[#7f6089] px-2 py-1.5 text-xs font-semibold text-white hover:border-white"
        >
          <Icon name="settings" className="h-3.5 w-3.5" /> Admin
        </Link>
      )}
      <Link
        href="/scanner"
        className="mt-3 flex items-center justify-center gap-1.5 rounded-lg bg-gold px-2 py-2 text-xs font-semibold text-plum hover:bg-gold-light"
      >
        <Icon name="scan" className="h-3.5 w-3.5" /> Staff scanner
      </Link>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <Link
          href={`/s/${auth.org.slug}`}
          target="_blank"
          className="flex items-center justify-center gap-1 rounded-lg border border-[#7f6089] px-2 py-1.5 text-xs font-medium text-white hover:border-white"
        >
          Store <Icon name="external" className="h-3.5 w-3.5" />
        </Link>
        <form action={logout}>
          <PendingButton className="flex w-full items-center justify-center gap-1 rounded-lg border border-[#7f6089] px-2 py-1.5 text-xs font-medium text-white hover:border-white">
            <Icon name="logout" className="h-3.5 w-3.5" /> Log out
          </PendingButton>
        </form>
      </div>
      <Link href="/password" className="mt-3 block text-center text-xs font-medium text-[#cdb9d4] hover:text-white">
        Change password
      </Link>
    </div>
  );
}

async function Businesses({ className }: { className?: string }) {
  const auth = await getAuth();
  if (!auth) return null;
  return <BusinessMenu businesses={await listMyBusinesses(auth.user.id)} currentId={auth.org.id} className={className} />;
}

async function Guard() {
  const auth = await getAuth();
  return auth && <BusinessGuard key={auth.org.id} orgId={auth.org.id} />;
}

async function Alerts() {
  const auth = await getAuth();
  if (!auth || (!auth.access && !auth.isAdmin)) return null;
  const locations = (await getLocations(auth)).map((l) => ({ id: l.id, name: l.name }));
  return <OrderAlerts key={auth.org.id} orgId={auth.org.id} locations={locations} base={process.env.BASE_PATH ?? ""} />;
}

async function TrialBanner() {
  const auth = await getAuth();
  if (!auth || auth.trialDaysLeft === null || auth.org.plan !== "trial") return null;
  const d = auth.trialDaysLeft;
  return (
    <div className="mb-6 flex items-center gap-2 rounded-xl bg-brand-50 px-4 py-2.5 text-sm text-brand-800 ring-1 ring-brand-200">
      <Icon name="clock" className="h-4 w-4" />
      {d > 0 ? `Free trial: ${d} day${d === 1 ? "" : "s"} left.` : "Your free trial ends today."}
      {auth.role === "owner" && (
        <Link href="/dashboard/billing" className="ml-auto font-semibold text-brand-700 hover:underline">
          Choose a plan
        </Link>
      )}
    </div>
  );
}

export default async function DashboardLayout({ children }: LayoutProps<"/dashboard">) {
  // The phone app only covers the staff scanner; plans and settings stay on the website.
  if (await isScannerApp()) redirect("/scanner");
  return (
    <div className={`${lux} flex min-h-screen bg-slate-50`}>
      <Suspense>
        <Guard />
      </Suspense>
      <aside className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col bg-plum text-white md:flex">
        <a href={HUB_URL} className="flex items-center gap-1.5 px-6 pt-4 text-xs font-medium text-[#cdb9d4] hover:text-white">
          <Icon name="arrowLeft" className="h-3.5 w-3.5" /> Geeks Hub
        </a>
        <Link href="/dashboard" className="px-6 pt-3 pb-5">
          <Wordmark dark className="text-[26px]" />
        </Link>
        <Suspense>
          <Businesses className="mx-3 mb-3" />
        </Suspense>
        <Suspense fallback={<StaticNav />}>
          <SideNav />
        </Suspense>
        <Suspense fallback={<div className="h-28" />}>
          <Account />
        </Suspense>
      </aside>
      <div className="min-w-0 flex-1">
        <Suspense>
          <AdminBanner />
        </Suspense>
        <header className="sticky top-0 z-10 bg-plum text-white md:hidden">
          <div className="flex items-center justify-between px-4 py-3">
            <div className="flex items-center gap-2">
              <a href={HUB_URL} className="rounded-lg p-1.5 text-[#dccbe1] hover:bg-white/10" aria-label="Back to Geeks Hub">
                <Icon name="arrowLeft" className="h-4 w-4" />
              </a>
              <Link href="/dashboard">
                <Wordmark dark className="text-[22px]" />
              </Link>
            </div>
            <div className="flex items-center gap-1">
              <Link href="/scanner" className="rounded-lg p-2 text-gold hover:bg-white/10" aria-label="Staff scanner">
                <Icon name="scan" />
              </Link>
              <Link href="/password" className="rounded-lg p-2 text-[#dccbe1] hover:bg-white/10" aria-label="Change password">
                <Icon name="settings" />
              </Link>
              <form action={logout}>
                <PendingButton className="rounded-lg p-2 text-[#dccbe1] hover:bg-white/10" aria-label="Log out">
                  <Icon name="logout" />
                </PendingButton>
              </form>
            </div>
          </div>
          <Suspense>
            <Businesses className="mx-3 mb-2" />
          </Suspense>
          <Suspense>
            <MobileNav />
          </Suspense>
        </header>
        <main className="mx-auto max-w-6xl px-4 py-6 md:px-10 md:py-10">
          <Suspense>
            <TrialBanner />
          </Suspense>
          <Suspense>
            <Alerts />
          </Suspense>
          {children}
        </main>
      </div>
    </div>
  );
}
