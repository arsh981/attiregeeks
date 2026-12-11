import Link from "next/link";
import { Suspense } from "react";
import { Icon, Logo } from "@/components/icons";
import { getSuperAdmin } from "@/lib/auth";
import { adminLogout } from "../actions";

async function Who() {
  const admin = await getSuperAdmin();
  if (!admin) return null;
  return <span className="hidden text-sm text-slate-400 sm:inline">{admin.email}</span>;
}

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-slate-50">
      <header className="sticky top-0 z-10 bg-slate-950 text-white">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3 md:px-8">
          <Link href="/admin" className="flex items-center gap-3">
            <Logo dark size="sm" />
            <span className="rounded-full bg-white/10 px-2.5 py-0.5 text-xs font-semibold ring-1 ring-white/20">Super admin</span>
          </Link>
          <div className="flex items-center gap-4">
            <Suspense>
              <Who />
            </Suspense>
            <form action={adminLogout}>
              <button className="flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm text-slate-300 ring-1 ring-white/15 hover:bg-white/10 hover:text-white">
                <Icon name="logout" className="h-4 w-4" /> Log out
              </button>
            </form>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-7xl px-4 py-8 md:px-8 md:py-10">{children}</main>
    </div>
  );
}
