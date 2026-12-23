import Link from "next/link";
import type { ReactNode } from "react";
import { Icon } from "@/components/icons";
import { BusinessGuard } from "@/components/business-guard";
import { switchBusiness } from "../(auth)/actions";
import { findCardBusiness } from "@/server/team";
import { isScannerApp } from "@/lib/scanner-app";
import { SubmitButton, SyncStatus } from "./ui";
import type { scannerContext } from "./auth";

type Ctx = Awaited<ReturnType<typeof scannerContext>>;

/** Scanner page frame: business, branch picker, connection status and the tab bar space. */
export async function ScannerFrame({ ctx, children, here }: { ctx: Ctx; children: ReactNode; here: string }) {
  const { auth, location, locations, businesses, isManager } = ctx;
  const app = await isScannerApp();
  const canSwitch = locations.length > 1 || businesses.length > 1;
  return (
    <div className="mx-auto flex max-w-md flex-col gap-5 px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-28">
      <BusinessGuard key={auth.org.id} orgId={auth.org.id} />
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
        <SyncStatus currency={auth.org.currency} orgId={auth.org.id} locationId={location.id} />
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

/** Shown for a scanned card this business doesn't have: another business's card, or a deleted customer. */
export async function CardNotFound({ ctx, here, card }: { ctx: Ctx; here: string; card: Parameters<typeof findCardBusiness>[2] }) {
  const [app, other] = await Promise.all([isScannerApp(), findCardBusiness(ctx.auth.user.id, ctx.auth.org.id, card)]);
  if (other)
    return (
      <ScannerFrame ctx={ctx} here={here}>
        <div role="alert" className="rounded-[28px] bg-white/5 p-6 text-center ring-1 ring-white/10">
          <Icon name="card" className="mx-auto h-8 w-8 text-white/30" />
          <p className="mt-2 font-semibold">This card is from {other.name}</p>
          <p className="mt-1 text-sm text-white/60">You&apos;re working in {ctx.auth.org.name} right now.</p>
          <form action={switchBusiness} className="mt-4">
            <input type="hidden" name="orgId" value={other.id} />
            <input type="hidden" name="next" value={here} />
            <SubmitButton>Switch to {other.name}</SubmitButton>
          </form>
          <Link href={app ? "/scanner?scan=1" : "/scanner"} className="mt-3 inline-block px-5 py-2 text-sm font-semibold text-white/60">
            Scan another card
          </Link>
        </div>
      </ScannerFrame>
    );
  return (
    <ScannerFrame ctx={ctx} here={here}>
      <div role="alert" className="rounded-[28px] bg-white/5 p-6 text-center ring-1 ring-white/10">
        <Icon name="card" className="mx-auto h-8 w-8 text-white/30" />
        <p className="mt-2 font-semibold">Card not found at {ctx.auth.org.name}</p>
        <p className="mt-1 text-sm text-white/60">
          You&apos;re logged in to {ctx.auth.org.name}. This card is from another business, or the customer was deleted.
        </p>
        <Link href={app ? "/scanner?scan=1" : "/scanner"} className="mt-4 inline-block rounded-2xl bg-white/10 px-5 py-3 text-sm font-semibold ring-1 ring-white/10">
          Scan another card
        </Link>
      </div>
    </ScannerFrame>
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
