import Link from "next/link";
import { Suspense } from "react";
import { flashFrom } from "@/lib/forms";
import { Camera } from "./camera";
import { lookupCustomer } from "./actions";
import { scannerAuth } from "./auth";

async function Scanner({ searchParams }: { searchParams: PageProps<"/scanner">["searchParams"] }) {
  const auth = await scannerAuth("/scanner");
  const { error } = flashFrom(await searchParams);
  return (
    <div className="mx-auto flex max-w-md flex-col gap-5 px-4 pt-6 pb-10">
      <header className="flex items-center justify-between">
        <div>
          <div className="text-lg font-bold">Scan a card</div>
          <div className="text-xs text-white/60">
            {auth.org.name} · {auth.user.name}
          </div>
        </div>
        {auth.role !== "staff" && (
          <Link href="/dashboard" className="rounded-full bg-white/10 px-3 py-1.5 text-xs font-medium">
            Dashboard
          </Link>
        )}
      </header>
      <Camera />
      {error && <p className="rounded-2xl bg-red-500/20 p-3 text-sm text-red-100 ring-1 ring-red-400/40">{error}</p>}
      <form action={lookupCustomer} className="flex gap-2">
        <input
          name="q"
          placeholder="No card? Phone or email"
          inputMode="email"
          className="min-w-0 flex-1 rounded-xl bg-white/10 px-4 py-3 text-sm placeholder:text-white/40 focus:ring-2 focus:ring-violet-400 focus:outline-none"
        />
        <button className="rounded-xl bg-violet-500 px-4 py-3 text-sm font-semibold">Find</button>
      </form>
      <p className="text-center text-xs text-white/40">Tip: add this page to your home screen to open it like an app.</p>
    </div>
  );
}

export default function ScannerPage({ searchParams }: PageProps<"/scanner">) {
  return (
    <Suspense fallback={<div className="p-6 text-sm text-white/60">Loading…</div>}>
      <Scanner searchParams={searchParams} />
    </Suspense>
  );
}
