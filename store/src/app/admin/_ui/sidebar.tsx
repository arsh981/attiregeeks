"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { Icon, type IconName } from "./icons";

const GROUPS: { title?: string; links: { href: string; label: string; icon: IconName; badge?: "orders" | "reviews" }[] }[] = [
  {
    links: [
      { href: "/admin/home", label: "Overview", icon: "home" },
      { href: "/admin/orders", label: "Orders", icon: "orders", badge: "orders" },
      { href: "/admin/products", label: "Products", icon: "products" },
      { href: "/admin/designs", label: "Designs", icon: "sparkle" },
      { href: "/admin/customers", label: "Customers", icon: "customers" },
    ],
  },
  {
    title: "Marketing",
    links: [
      { href: "/admin/discounts", label: "Discounts", icon: "discount" },
      { href: "/admin/reviews", label: "Reviews", icon: "reviews", badge: "reviews" },
      { href: "/admin/subscribers", label: "Subscribers", icon: "subscribers" },
    ],
  },
  {
    title: "Online store",
    links: [
      { href: "/admin/theme", label: "Theme", icon: "theme" },
      { href: "/admin/pages", label: "Pages", icon: "pages" },
      { href: "/admin/setup", label: "Setup", icon: "setup" },
    ],
  },
];

function isActive(path: string, href: string) {
  return path === href || path.startsWith(`${href}/`);
}

export function AdminSidebar({ badges, logout }: { badges: { orders: number; reviews: number }; logout: (form: FormData) => void | Promise<void> }) {
  const path = usePathname();
  const [open, setOpen] = useState(false);

  const nav = (
    <nav className="flex h-full flex-col gap-6 overflow-y-auto px-3 py-5" onClick={(e) => (e.target as HTMLElement).closest("a") && setOpen(false)}>
      {GROUPS.map((g, i) => (
        <div key={i}>
          {g.title && <p className="mb-1 px-3 text-[11px] font-semibold uppercase tracking-wider text-white/40">{g.title}</p>}
          <ul className="space-y-0.5">
            {g.links.map((l) => {
              const active = isActive(path, l.href);
              const n = l.badge ? badges[l.badge] : 0;
              return (
                <li key={l.href}>
                  <Link
                    href={l.href}
                    aria-current={active ? "page" : undefined}
                    className={`flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium transition ${active ? "bg-white/10 text-white" : "text-white/65 hover:bg-white/5 hover:text-white"}`}
                  >
                    <Icon name={l.icon} className={`size-[18px] ${active ? "text-gold" : ""}`} />
                    {l.label}
                    {n > 0 && <span className="ml-auto rounded-full bg-gold px-2 text-xs font-bold text-night-950">{n}</span>}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
      <div className="mt-auto space-y-0.5 border-t border-white/10 pt-4">
        <a href="/" target="_blank" rel="noreferrer" className="flex items-center gap-3 rounded-xl px-3 py-2 text-sm text-white/65 hover:bg-white/5 hover:text-white">
          <Icon name="external" className="size-[18px]" /> View store
        </a>
        <form action={logout}>
          <button className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-sm text-white/65 hover:bg-white/5 hover:text-white">
            <Icon name="logout" className="size-[18px]" /> Sign out
          </button>
        </form>
      </div>
    </nav>
  );

  const brand = (
    <Link href="/admin/home" className="flex items-center gap-2.5">
      <span className="grid size-8 place-items-center rounded-lg bg-gradient-to-br from-neon-cyan to-neon-purple text-sm font-black text-white">AG</span>
      <span className="leading-tight">
        <span className="block text-sm font-bold text-white">AttireGeeks</span>
        <span className="block text-[11px] text-white/50">Store admin</span>
      </span>
    </Link>
  );

  return (
    <>
      {/* Phone: top bar with a slide-out menu */}
      <div className="sticky top-0 z-30 flex items-center justify-between bg-night-900 px-4 py-3 lg:hidden">
        {brand}
        <button onClick={() => setOpen(true)} className="rounded-lg p-2 text-white/80 hover:bg-white/10" aria-label="Open menu">
          <Icon name="menu" />
        </button>
      </div>
      {open && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <button className="absolute inset-0 bg-black/50" aria-label="Close menu" onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-0 left-0 flex w-72 flex-col bg-night-900">
            <div className="flex items-center justify-between px-5 pt-5">
              {brand}
              <button onClick={() => setOpen(false)} className="rounded-lg p-2 text-white/80 hover:bg-white/10" aria-label="Close menu">
                <Icon name="close" />
              </button>
            </div>
            {nav}
          </aside>
        </div>
      )}
      {/* Desktop: fixed sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col bg-night-900 lg:flex">
        <div className="px-6 pt-6">{brand}</div>
        {nav}
      </aside>
    </>
  );
}
