import Link from "next/link";
import { Suspense } from "react";
import { getAuth } from "@/lib/auth";
import { logout } from "../(auth)/actions";

const NAV = [
  { href: "/dashboard", label: "Overview" },
  { href: "/dashboard/orders", label: "Orders & POS" },
  { href: "/dashboard/menu", label: "Menu" },
  { href: "/dashboard/customers", label: "Customers" },
  { href: "/dashboard/segments", label: "Segments" },
  { href: "/dashboard/reviews", label: "Reviews" },
  { href: "/dashboard/automations", label: "Automations" },
  { href: "/dashboard/messages", label: "Messages" },
  { href: "/dashboard/locations", label: "Locations" },
  { href: "/dashboard/team", label: "Team" },
  { href: "/dashboard/settings", label: "Settings" },
];

async function Account() {
  const auth = await getAuth();
  if (!auth) return null;
  return (
    <div className="border-t border-slate-800 p-4 text-sm">
      <div className="font-medium text-white">{auth.org.name}</div>
      <div className="text-slate-400">
        {auth.user.name} · {auth.role}
      </div>
      <div className="mt-2 flex gap-3">
        <Link href={`/s/${auth.org.slug}`} className="text-indigo-300 hover:text-white" target="_blank">
          Ordering page ↗
        </Link>
        <form action={logout}>
          <button className="text-slate-400 hover:text-white">Log out</button>
        </form>
      </div>
    </div>
  );
}

export default function DashboardLayout({ children }: LayoutProps<"/dashboard">) {
  return (
    <div className="flex min-h-screen bg-slate-50">
      <aside className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col bg-slate-900 md:flex">
        <Link href="/dashboard" className="px-5 py-5 text-lg font-bold text-white">
          Loyalty<span className="text-indigo-400">Geeks</span>
        </Link>
        <nav className="flex-1 space-y-0.5 overflow-y-auto px-3">
          {NAV.map((n) => (
            <Link key={n.href} href={n.href} className="block rounded-md px-3 py-2 text-sm text-slate-300 hover:bg-slate-800 hover:text-white">
              {n.label}
            </Link>
          ))}
        </nav>
        <Suspense fallback={<div className="h-24" />}>
          <Account />
        </Suspense>
      </aside>
      <div className="flex-1">
        <nav className="flex gap-1 overflow-x-auto border-b border-slate-200 bg-white px-3 py-2 md:hidden">
          {NAV.map((n) => (
            <Link key={n.href} href={n.href} className="whitespace-nowrap rounded-md px-2 py-1 text-sm text-slate-600">
              {n.label}
            </Link>
          ))}
        </nav>
        <main className="mx-auto max-w-6xl p-4 md:p-8">{children}</main>
      </div>
    </div>
  );
}
