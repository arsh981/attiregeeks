import { Suspense } from "react";
import { Icon } from "@/components/icons";
import { PendingButton } from "@/components/pending-button";
import { flashFrom } from "@/lib/forms";
import { findGift, sellGift } from "../actions";
import { scannerContext } from "../auth";
import { Loading, ScannerFrame } from "../shell";
import { SubmitButton, Toast } from "../ui";

const AMOUNTS = [10, 25, 50, 100];
const field =
  "w-full rounded-2xl bg-white/[0.06] px-4 py-3.5 text-[15px] ring-1 ring-white/10 placeholder:text-white/35 focus:ring-2 focus:ring-brand-400 focus:outline-none";

async function Gift({ searchParams }: PageProps<"/scanner/gift">) {
  const ctx = await scannerContext("/scanner/gift");
  return (
    <ScannerFrame ctx={ctx} here="/scanner/gift">
      <Toast {...flashFrom(await searchParams)} />
      <div>
        <h1 className="text-2xl font-semibold">Gift cards</h1>
        <p className="mt-1 text-sm text-white/60">Sell a new card, or scan or type a code to check and spend a balance.</p>
      </div>

      <section className="rounded-[28px] bg-white/[0.04] p-4 ring-1 ring-white/10">
        <div className="mb-3 flex items-center gap-2 text-sm font-semibold">
          <Icon name="gift" className="h-4 w-4 text-fuchsia-300" /> Sell a gift card
        </div>
        <div className="grid grid-cols-4 gap-2">
          {AMOUNTS.map((a) => (
            <form key={a} action={sellGift}>
              <input type="hidden" name="amount" value={a} />
              <PendingButton className="w-full rounded-2xl bg-white/[0.08] py-4 text-lg font-semibold tabular-nums ring-1 ring-white/10 transition hover:bg-white/[0.14] active:scale-95">
                ${a}
              </PendingButton>
            </form>
          ))}
        </div>
        <form action={sellGift} className="mt-2 flex gap-2">
          <input name="amount" inputMode="decimal" required placeholder="Other amount" className={field} />
          <div className="w-28 shrink-0">
            <SubmitButton>Sell</SubmitButton>
          </div>
        </form>
        <p className="mt-2 text-xs text-white/40">Take payment on your till first. Tap an amount and the card is made right away.</p>
      </section>

      <section className="rounded-[28px] bg-white/[0.04] p-4 ring-1 ring-white/10">
        <div className="mb-3 flex items-center gap-2 text-sm font-semibold">
          <Icon name="card" className="h-4 w-4 text-sky-300" /> Check or spend a card
        </div>
        <form action={findGift} className="flex gap-2">
          <input name="code" required placeholder="XXXX-XXXX-XXXX" autoCapitalize="characters" autoComplete="off" className={`${field} font-mono tracking-widest uppercase`} />
          <div className="w-28 shrink-0">
            <SubmitButton variant="white">Open</SubmitButton>
          </div>
        </form>
        <p className="mt-2 text-xs text-white/40">Or scan the gift card&apos;s QR code from the Scan tab.</p>
      </section>
    </ScannerFrame>
  );
}

export default function GiftPage(props: PageProps<"/scanner/gift">) {
  return (
    <Suspense fallback={<Loading />}>
      <Gift {...props} />
    </Suspense>
  );
}
