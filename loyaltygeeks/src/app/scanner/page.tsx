import Link from "next/link";
import { Suspense } from "react";
import { Icon } from "@/components/icons";
import { flashFrom } from "@/lib/forms";
import { formatMoney } from "@/lib/loyalty";
import { activityTotals } from "@/server/staff";
import { isUuid, memberNumber } from "@/server/wallet";
import { isScannerApp } from "@/lib/scanner-app";
import { Camera } from "./camera";
import { lookupCustomer } from "./actions";
import { scannerContext } from "./auth";
import { NativeScan } from "./native-scan";
import { Loading, ScannerFrame } from "./shell";
import { LastCustomer } from "./last-customer";
import { SubmitButton, Toast } from "./ui";

async function Scanner({ searchParams }: { searchParams: PageProps<"/scanner">["searchParams"] }) {
  const ctx = await scannerContext("/scanner");
  const sp = await searchParams;
  const flash = flashFrom(sp);
  const done = typeof sp.done === "string" && isUuid(sp.done) ? sp.done : null;
  const app = await isScannerApp();
  const today = await activityTotals({ orgId: ctx.auth.org.id, userId: ctx.auth.user.id, days: 1 });
  return (
    <ScannerFrame ctx={ctx} here="/scanner">
      {done && !flash.error ? <LastCustomer key={flash.id} org={ctx.auth.org} customerId={done} msg={flash.msg} /> : <Toast {...flash} />}
      {ctx.needsPick && (
        <Link
          href="/scanner/location"
          className="flex items-center gap-3 rounded-2xl bg-amber-400/10 p-3.5 text-sm text-amber-100 ring-1 ring-amber-300/30"
        >
          <Icon name="pin" className="h-5 w-5 shrink-0" />
          <span className="flex-1">Which location are you at? Points will go to {ctx.location.name} until you pick.</span>
          <Icon name="chevronRight" className="h-4 w-4" />
        </Link>
      )}
      {app ? <NativeScan currency={ctx.auth.org.currency} autoStart={sp.scan === "1"} /> : <Camera key={flash.id} currency={ctx.auth.org.currency} justDone={done ? [done, memberNumber(done)] : undefined} />}
      <form action={lookupCustomer} className="flex gap-2">
        <div className="flex min-w-0 flex-1 items-center gap-2 rounded-2xl bg-white/[0.06] px-4 ring-1 ring-white/10 focus-within:ring-2 focus-within:ring-brand-400">
          <Icon name="users" className="h-4 w-4 shrink-0 text-white/40" />
          <input
            name="q"
            placeholder="No card? Phone, email, member # or gift code"
            autoComplete="off"
            className="min-w-0 flex-1 bg-transparent py-3.5 text-sm placeholder:text-white/40 focus:outline-none"
          />
        </div>
        <div className="w-24">
          <SubmitButton variant="white">Find</SubmitButton>
        </div>
      </form>
      <Link href="/scanner/shift" className="grid grid-cols-3 divide-x divide-white/10 rounded-2xl bg-white/[0.04] py-3 text-center ring-1 ring-white/10">
        <Stat label="Your scans today" value={today.actions} />
        <Stat label="Points given" value={today.pointsGiven} />
        <Stat label="Sales logged" value={formatMoney(Math.round(today.salesCents / 100) * 100, ctx.auth.org.currency).replace(/\.00$/, "")} />
      </Link>
      {!app && <p className="text-center text-xs text-white/35">Add this page to your home screen to open it like an app. It keeps scanning with no wifi.</p>}
    </ScannerFrame>
  );
}

function Stat({ label, value }: { label: string; value: number | string }) {
  return (
    <div>
      <div className="text-lg font-semibold tabular-nums">{typeof value === "number" ? value.toLocaleString("en-US") : value}</div>
      <div className="text-[11px] text-white/50">{label}</div>
    </div>
  );
}

export default function ScannerPage({ searchParams }: PageProps<"/scanner">) {
  return (
    <Suspense fallback={<Loading />}>
      <Scanner searchParams={searchParams} />
    </Suspense>
  );
}
