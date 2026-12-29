import Link from "next/link";
import { Wordmark } from "@/components/icons";

const TABS = { businesses: ["/admin", "Businesses"], reports: ["/admin/reports", "Reports"] } as const;

/** Top bar shared by the admin pages. */
export function AdminHeader({ email, tab }: { email: string; tab: keyof typeof TABS }) {
  return (
    <header className="bg-plum text-white">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-x-6 gap-y-3 px-4 py-4 md:px-8">
        <div className="flex items-center gap-3">
          <Wordmark dark />
          <span className="rounded-full border border-gold px-2 py-0.5 text-xs font-medium text-gold-light">Admin</span>
        </div>
        <nav className="order-last flex w-full gap-1 sm:order-none sm:mr-auto sm:w-auto" aria-label="Admin">
          {(Object.keys(TABS) as (keyof typeof TABS)[]).map((k) => (
            <Link
              key={k}
              href={TABS[k][0]}
              aria-current={k === tab ? "page" : undefined}
              className={`rounded-lg px-3 py-1.5 text-sm font-semibold ${k === tab ? "bg-white/12 text-white" : "text-[#e0d1e5] hover:bg-white/8 hover:text-white"}`}
            >
              {TABS[k][1]}
            </Link>
          ))}
        </nav>
        <div className="flex items-center gap-4 text-sm">
          <span className="hidden text-[#cdb9d4] lg:inline">{email}</span>
          <Link href="/dashboard" className="font-semibold text-gold hover:underline">
            My dashboard →
          </Link>
        </div>
      </div>
    </header>
  );
}
