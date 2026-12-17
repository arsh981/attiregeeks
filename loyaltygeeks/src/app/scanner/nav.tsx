"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Icon, type IconName } from "@/components/icons";
import { cx } from "@/components/ui";

const TABS: { href: string; label: string; icon: IconName; match: (p: string) => boolean }[] = [
  { href: "/scanner", label: "Scan", icon: "scan", match: (p) => p === "/scanner" || p.startsWith("/scanner/c/") },
  { href: "/scanner/gift", label: "Gift cards", icon: "gift", match: (p) => p.startsWith("/scanner/gift") || p.startsWith("/scanner/g/") },
  { href: "/scanner/shift", label: "Shift", icon: "history", match: (p) => p.startsWith("/scanner/shift") },
];

/** Bottom tab bar, like a native app. */
export function TabBar() {
  const path = usePathname();
  return (
    <nav className="fixed inset-x-0 bottom-0 z-30 border-t border-white/10 bg-slate-950/80 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl">
      <div className="mx-auto grid max-w-md grid-cols-3">
        {TABS.map((t) => {
          const active = t.match(path);
          return (
            <Link
              key={t.href}
              href={t.href}
              aria-current={active ? "page" : undefined}
              className={cx("flex flex-col items-center gap-1 py-2.5 text-[11px] font-semibold transition", active ? "text-white" : "text-white/40")}
            >
              <span className={cx("grid h-8 w-12 place-items-center rounded-full transition", active && "bg-white/10")}>
                <Icon name={t.icon} className="h-5 w-5" />
              </span>
              {t.label}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
