"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Icon, type IconName } from "@/components/icons";
import { cx } from "@/components/ui";

export const NAV: { section: string; items: { href: string; label: string; icon: IconName }[] }[] = [
  {
    section: "Sell",
    items: [
      { href: "/dashboard", label: "Overview", icon: "home" },
      { href: "/dashboard/orders", label: "Orders & POS", icon: "receipt" },
      { href: "/dashboard/sales", label: "Daily sales", icon: "chart" },
      { href: "/dashboard/menu", label: "Menu", icon: "utensils" },
      { href: "/dashboard/delivery", label: "Delivery", icon: "truck" },
      { href: "/dashboard/payments", label: "Card payments", icon: "card" },
      { href: "/dashboard/integrations", label: "POS integrations", icon: "zap" },
    ],
  },
  {
    section: "Customers",
    items: [
      { href: "/dashboard/customers", label: "Customers", icon: "users" },
      { href: "/dashboard/program", label: "Loyalty program", icon: "sparkle" },
      { href: "/dashboard/features", label: "Features", icon: "plus" },
      { href: "/dashboard/wallet", label: "Wallet cards", icon: "gift" },
      { href: "/dashboard/gift-cards", label: "Gift cards & credit", icon: "card" },
      { href: "/dashboard/segments", label: "Segments", icon: "filter" },
      { href: "/dashboard/reviews", label: "Reviews", icon: "star" },
    ],
  },
  {
    section: "Marketing",
    items: [
      { href: "/dashboard/offers", label: "Offers", icon: "message" },
      { href: "/dashboard/automations", label: "Automations", icon: "zap" },
      { href: "/dashboard/messages", label: "Messages", icon: "mail" },
    ],
  },
  {
    section: "Business",
    items: [
      { href: "/dashboard/activity", label: "Staff activity", icon: "history" },
      { href: "/dashboard/rewards-fund", label: "Monthly report", icon: "coins" },
      { href: "/dashboard/locations", label: "Locations", icon: "pin" },
      { href: "/dashboard/team", label: "Team", icon: "team" },
      { href: "/dashboard/settings", label: "Settings", icon: "settings" },
      { href: "/dashboard/billing", label: "Plan & billing", icon: "card" },
    ],
  },
];

const ALL = NAV.flatMap((s) => s.items);

function isActive(path: string, href: string) {
  return href === "/dashboard" ? path === href : path === href || path.startsWith(href + "/");
}

export function SideNav() {
  const path = usePathname();
  return (
    <nav className="flex-1 space-y-6 overflow-y-auto px-3 py-2">
      {NAV.map((s) => (
        <div key={s.section}>
          <div className="px-3 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">{s.section}</div>
          <div className="space-y-0.5">
            {s.items.map((n) => {
              const active = isActive(path, n.href);
              return (
                <Link
                  key={n.href}
                  href={n.href}
                  aria-current={active ? "page" : undefined}
                  className={cx(
                    "group flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium transition",
                    active ? "bg-brand-50 text-brand-700" : "text-slate-600 hover:bg-slate-100 hover:text-slate-900",
                  )}
                >
                  <Icon
                    name={n.icon}
                    className={cx("h-[18px] w-[18px]", active ? "text-brand-600" : "text-slate-400 group-hover:text-slate-600")}
                  />
                  {n.label}
                </Link>
              );
            })}
          </div>
        </div>
      ))}
    </nav>
  );
}

export function MobileNav() {
  const path = usePathname();
  return (
    <nav className="flex gap-1 overflow-x-auto px-3 pb-2 [scrollbar-width:none]">
      {ALL.map((n) => {
        const active = isActive(path, n.href);
        return (
          <Link
            key={n.href}
            href={n.href}
            aria-current={active ? "page" : undefined}
            className={cx(
              "flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1.5 text-sm font-medium",
              active ? "bg-brand-600 text-white" : "bg-slate-100 text-slate-600",
            )}
          >
            <Icon name={n.icon} className="h-4 w-4" />
            {n.label}
          </Link>
        );
      })}
    </nav>
  );
}

/** Same links without active state, shown while the client nav loads. */
export function StaticNav() {
  return (
    <nav className="flex-1 space-y-6 overflow-y-auto px-3 py-2">
      {NAV.map((s) => (
        <div key={s.section}>
          <div className="px-3 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">{s.section}</div>
          {s.items.map((n) => (
            <Link key={n.href} href={n.href} className="flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium text-slate-600">
              <Icon name={n.icon} className="h-[18px] w-[18px] text-slate-400" />
              {n.label}
            </Link>
          ))}
        </div>
      ))}
    </nav>
  );
}
