import Link from "next/link";
import { Logo } from "@/components/icons";
import { Badge } from "@/components/ui";

const TABS = { businesses: ["/admin", "Businesses"], reports: ["/admin/reports", "Reports"] } as const;

/** Top bar shared by the admin pages. */
export function AdminHeader({ email, tab }: { email: string; tab: keyof typeof TABS }) {
  return (
    <header className="border-b border-slate-200 bg-white">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-x-6 gap-y-3 px-4 py-4 md:px-8">
        <div className="flex items-center gap-3">
          <Logo />
          <Badge tone="brand">Admin</Badge>
        </div>
        <nav className="order-last flex w-full gap-1 sm:order-none sm:mr-auto sm:w-auto" aria-label="Admin">
          {(Object.keys(TABS) as (keyof typeof TABS)[]).map((k) => (
            <Link
              key={k}
              href={TABS[k][0]}
              aria-current={k === tab ? "page" : undefined}
              className={`rounded-lg px-3 py-1.5 text-sm font-semibold ${k === tab ? "bg-brand-50 text-brand-700" : "text-slate-600 hover:bg-slate-100"}`}
            >
              {TABS[k][1]}
            </Link>
          ))}
        </nav>
        <div className="flex items-center gap-4 text-sm">
          <span className="hidden text-slate-500 lg:inline">{email}</span>
          <Link href="/dashboard" className="font-semibold text-brand-600 hover:underline">
            My dashboard →
          </Link>
        </div>
      </div>
    </header>
  );
}
