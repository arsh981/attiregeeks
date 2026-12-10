import Link from "next/link";
import type { ReactNode } from "react";
import { Icon } from "./icons";

/** Branded banner at the top of a business's customer-facing pages. */
export function StoreHero({
  name,
  subtitle,
  back,
  children,
}: {
  name: string;
  subtitle?: ReactNode;
  back?: { href: string; label: string };
  children?: ReactNode;
}) {
  return (
    <div className="bg-brand-gradient relative overflow-hidden text-white">
      <div className="absolute -top-20 -right-10 h-64 w-64 rounded-full bg-white/10 blur-2xl" />
      <div className="relative mx-auto max-w-5xl px-4 pt-6 pb-10 md:px-6 md:pb-14">
        {back && (
          <Link href={back.href} className="inline-flex items-center gap-1 text-sm font-medium text-white/80 hover:text-white">
            <Icon name="arrowLeft" className="h-4 w-4" /> {back.label}
          </Link>
        )}
        <div className="mt-6 flex items-center gap-4">
          <span className="grid h-14 w-14 shrink-0 place-items-center rounded-2xl bg-white text-2xl font-bold text-brand-700 shadow-lg">
            {name.trim()[0]?.toUpperCase() ?? "?"}
          </span>
          <div>
            <h1 className="text-3xl font-bold tracking-tight md:text-4xl">{name}</h1>
            {subtitle && <p className="mt-1 text-white/85">{subtitle}</p>}
          </div>
        </div>
        {children}
      </div>
    </div>
  );
}
