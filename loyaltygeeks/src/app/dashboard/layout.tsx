import Link from "next/link";
import { Suspense } from "react";
import { getAuth } from "@/lib/auth";
import { Icon, Logo } from "@/components/icons";
import { logout } from "../(auth)/actions";
import { exitStore } from "../admin/actions";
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
    <div className="m-3 rounded-2xl bg-slate-50 p-3 ring-1 ring-slate-900/5">
      <div className="flex items-center gap-3">
        <span className="bg-brand-gradient grid h-9 w-9 shrink-0 place-items-center rounded-full text-sm font-semibold text-white">
          {initials(auth.user.name) || "?"}
        </span>
        <div className="min-w-0">
          <div className="truncate text-sm font-semibold text-slate-900">{auth.org.name}</div>
          <div className="truncate text-xs capitalize text-slate-500">
            {auth.user.name} · {auth.role}
          </div>
        </div>
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <Link
          href={`/s/${auth.org.slug}`}
          target="_blank"
          className="flex items-center justify-center gap-1 rounded-lg bg-white px-2 py-1.5 text-xs font-medium text-slate-700 ring-1 ring-slate-200 hover:text-brand-700"
        >
          Store <Icon name="external" className="h-3.5 w-3.5" />
        </Link>
        <form action={logout}>
          <button className="flex w-full items-center justify-center gap-1 rounded-lg bg-white px-2 py-1.5 text-xs font-medium text-slate-700 ring-1 ring-slate-200 hover:text-red-600">
            <Icon name="logout" className="h-3.5 w-3.5" /> Log out
          </button>
        </form>
      </div>
    </div>
  );
}

/** Shown when the platform super admin has opened this business from /admin. */
async function AdminBanner() {
  const auth = await getAuth();
  if (!auth?.impersonating) return null;
  return (
    <div className="flex flex-wrap items-center justify-center gap-3 bg-slate-950 px-4 py-2 text-sm text-white">
      <span>
        Super admin · viewing <b>{auth.org.name}</b> as owner
      </span>
      <form action={exitStore}>
        <button className="rounded-lg bg-white/10 px-3 py-1 text-xs font-semibold ring-1 ring-white/20 hover:bg-white/20">Back to admin</button>
      </form>
    </div>
  );
}

export default function DashboardLayout({ children }: LayoutProps<"/dashboard">) {
  return (
    <div className="flex min-h-screen bg-slate-50">
      <aside className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col border-r border-slate-200 bg-white md:flex">
        <Link href="/dashboard" className="px-6 pt-6 pb-5">
          <Logo />
        </Link>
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
        <header className="sticky top-0 z-10 border-b border-slate-200 bg-white/90 backdrop-blur md:hidden">
          <div className="flex items-center justify-between px-4 py-3">
            <Link href="/dashboard">
              <Logo size="sm" />
            </Link>
            <form action={logout}>
              <button className="rounded-lg p-2 text-slate-500 hover:bg-slate-100" aria-label="Log out">
                <Icon name="logout" />
              </button>
            </form>
          </div>
          <Suspense>
            <MobileNav />
          </Suspense>
        </header>
        <main className="mx-auto max-w-6xl px-4 py-6 md:px-10 md:py-10">{children}</main>
      </div>
    </div>
  );
}
