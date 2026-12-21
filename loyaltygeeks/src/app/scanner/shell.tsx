import Link from "next/link";
import type { ReactNode } from "react";
import { Icon } from "@/components/icons";
import { isScannerApp } from "@/lib/scanner-app";
import { SyncStatus } from "./ui";
import type { scannerContext } from "./auth";

type Ctx = Awaited<ReturnType<typeof scannerContext>>;

/** Scanner page frame: business, branch picker, connection status and the tab bar space. */
export async function ScannerFrame({ ctx, children, here }: { ctx: Ctx; children: ReactNode; here: string }) {
  const { auth, location, locations, isManager } = ctx;
  const app = await isScannerApp();
  const canSwitch = locations.length > 1 && !auth.locationScope;
  return (
    <div className="mx-auto flex max-w-md flex-col gap-5 px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-28">
      <header className="flex items-center gap-3">
        <span className="bg-brand-gradient grid h-10 w-10 shrink-0 place-items-center rounded-2xl text-base font-bold shadow-lg shadow-fuchsia-900/40">
          {auth.org.name.slice(0, 1).toUpperCase()}
        </span>
        <div className="min-w-0 flex-1">
          <div className="truncate text-[15px] font-semibold">{auth.org.name}</div>
          {canSwitch ? (
            <Link href={`/scanner/location?next=${encodeURIComponent(here)}`} className="flex items-center gap-1 text-xs text-white/60">
              <Icon name="pin" className="h-3.5 w-3.5" />
              <span className="truncate">{location.name}</span>
              <Icon name="chevronRight" className="h-3 w-3 rotate-90" />
            </Link>
          ) : (
            <div className="flex items-center gap-1 truncate text-xs text-white/60">
              <Icon name="pin" className="h-3.5 w-3.5" /> {location.name} · {auth.user.name.split(" ")[0]}
            </div>
          )}
        </div>
        <SyncStatus currency={auth.org.currency} />
        {isManager && !app && (
          <Link href="/dashboard" className="rounded-full bg-white/10 p-2 ring-1 ring-white/10" aria-label="Dashboard">
            <Icon name="home" className="h-4 w-4" />
          </Link>
        )}
      </header>
      {children}
    </div>
  );
}

export function Loading() {
  return (
    <div className="mx-auto flex max-w-md flex-col gap-5 px-4 pt-6">
      <div className="h-10 w-2/3 animate-pulse rounded-2xl bg-white/5" />
      <div className="aspect-square w-full animate-pulse rounded-[28px] bg-white/5" />
      <div className="h-14 w-full animate-pulse rounded-2xl bg-white/5" />
    </div>
  );
}
