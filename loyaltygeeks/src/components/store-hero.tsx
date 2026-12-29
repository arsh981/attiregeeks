import Link from "next/link";
import type { ReactNode } from "react";
import type { StoreLook } from "@/server/store-look";
import { Icon } from "./icons";

/** Top of a business's customer-facing pages, in its own color with its logo and banner. */
export function StoreHero({
  name,
  subtitle,
  back,
  look,
  children,
}: {
  name: string;
  subtitle?: ReactNode;
  back?: { href: string; label: string };
  look: Pick<StoreLook, "logoUrl" | "bannerUrl">;
  children?: ReactNode;
}) {
  return (
    <header className="bg-(--store-bg) text-(--store-ink)">
      {/* Pages without extra facts here pull a card up over the bottom edge, so leave room for it. */}
      <div className={`mx-auto max-w-6xl px-4 pt-4 md:px-6 md:pt-6 ${children ? "pb-6 md:pb-10" : "pb-12 md:pb-16"}`}>
        {back && (
          <Link href={back.href} className="inline-flex items-center gap-1.5 py-1 text-sm hover:underline">
            <Icon name="arrowLeft" className="h-4 w-4" /> {back.label}
          </Link>
        )}
        <div className="mt-3 md:mt-6 md:flex md:items-center md:justify-between md:gap-12">
          {look.bannerUrl && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={look.bannerUrl}
              alt=""
              className="-mx-4 mb-6 aspect-[375/123] w-[calc(100%+2rem)] max-w-none object-cover md:order-2 md:mx-0 md:mb-0 md:w-[45%] md:rounded-lg"
            />
          )}
          <div className="min-w-0">
            {look.logoUrl && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={look.logoUrl} alt="" className="mb-4 h-20 max-w-full object-contain object-left md:h-28" />
            )}
            <h1 className="font-display text-4xl leading-[1.08] text-balance md:text-6xl">{name}</h1>
            {subtitle && <p className="mt-3 text-(--store-label)">{subtitle}</p>}
          </div>
        </div>
        {children}
      </div>
    </header>
  );
}
