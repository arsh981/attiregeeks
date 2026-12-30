import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Icon } from "@/components/icons";
import { GiftCardArt } from "@/components/gift-card";
import { flashFrom } from "@/lib/forms";
import { currencySymbol, formatMoney } from "@/lib/loyalty";
import { normalizeGiftCode } from "@/lib/scan";
import { ACTION_LABELS, findGiftCard, listActivity } from "@/server/staff";
import { findCardBusiness } from "@/server/team";
import { spendGift } from "../../actions";
import { scannerContext } from "../../auth";
import { CardNotFound, Loading, ScannerFrame } from "../../shell";
import { SubmitButton, Toast } from "../../ui";

async function Card({ params, searchParams }: PageProps<"/scanner/g/[code]">) {
  const raw = (await params).code;
  const code = normalizeGiftCode(decodeURIComponent(raw));
  const here = `/scanner/g/${code ?? raw}`;
  const ctx = await scannerContext(here);
  if (!code) notFound();
  const card = await findGiftCard(ctx.auth.org.id, code);
  const flash = flashFrom(await searchParams);
  if (!card && (await findCardBusiness(ctx.auth.user.id, ctx.auth.org.id, { giftCode: code }))) return <CardNotFound ctx={ctx} here={here} card={{ giftCode: code }} />;
  if (!card)
    return (
      <ScannerFrame ctx={ctx} here={here}>
        <Toast {...flash} />
        <div className="rounded-[28px] bg-white/5 p-6 text-center ring-1 ring-white/10">
          <Icon name="card" className="mx-auto h-8 w-8 text-white/30" />
          <p className="mt-2 font-semibold">No gift card with code {code}</p>
          <p className="mt-1 text-sm text-white/50">Check the code, or that it&apos;s from {ctx.auth.org.name}.</p>
          <Link href="/scanner/gift" className="mt-4 inline-block text-sm text-brand-200">
            Try another code
          </Link>
        </div>
      </ScannerFrame>
    );
  const log = await listActivity({ orgId: ctx.auth.org.id, giftCardId: card.id, limit: 20 });
  const live = !card.disabledAt && card.balanceCents > 0;

  return (
    <ScannerFrame ctx={ctx} here={here}>
      <Toast {...flash} />
      <Link href="/scanner/gift" className="-mb-2 flex items-center gap-1 text-sm text-white/60">
        <Icon name="arrowLeft" className="h-4 w-4" /> Gift cards
      </Link>
      <div className="animate-pop">
        <GiftCardArt business={ctx.auth.org.name} code={card.code} balanceCents={card.balanceCents} initialCents={card.initialCents} cancelled={!!card.disabledAt} currency={ctx.auth.org.currency} />
      </div>
      {live ? (
        <form action={spendGift} className="space-y-2 rounded-[28px] bg-white/[0.04] p-4 ring-1 ring-white/10">
          <input type="hidden" name="code" value={card.code} />
          <label htmlFor="gift-amount" className="text-sm font-semibold">
            Spend from this card
          </label>
          <div className="flex items-baseline gap-1 rounded-2xl bg-white/[0.06] px-4 py-3 ring-1 ring-white/10 focus-within:ring-2 focus-within:ring-brand-400">
            <span className="text-2xl text-white/40">{currencySymbol(ctx.auth.org.currency)}</span>
            <input
              id="gift-amount"
              name="amount"
              inputMode="decimal"
              required
              placeholder="0.00"
              className="w-full bg-transparent text-3xl font-semibold tabular-nums placeholder:text-white/20 focus:outline-none"
            />
          </div>
          <SubmitButton icon="minus">Take off card</SubmitButton>
          <p className="text-center text-xs text-white/40">Up to {formatMoney(card.balanceCents, ctx.auth.org.currency)}</p>
        </form>
      ) : (
        <p className="rounded-2xl bg-white/5 p-4 text-center text-sm text-white/60 ring-1 ring-white/10">
          {card.disabledAt ? "This card was cancelled by a manager." : "This card has been fully spent."}
        </p>
      )}
      {log.length > 0 && (
        <ul className="divide-y divide-white/5 rounded-2xl bg-white/[0.03] ring-1 ring-white/10">
          {log.map((a) => (
            <li key={a.id} className="flex items-center justify-between px-4 py-2.5 text-sm">
              <div>
                <div>{ACTION_LABELS[a.action]}</div>
                <div className="text-xs text-white/40">
                  {a.createdAt.toLocaleDateString("en-US", { month: "short", day: "numeric" })} · {a.staffName ?? "Team"} · {a.locationName ?? ""}
                </div>
              </div>
              <span className={a.amountCents < 0 ? "text-rose-300" : "text-emerald-300"}>
                {a.amountCents < 0 ? "−" : "+"}
                {formatMoney(Math.abs(a.amountCents), ctx.auth.org.currency)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </ScannerFrame>
  );
}

export default function GiftCardPage(props: PageProps<"/scanner/g/[code]">) {
  return (
    <Suspense fallback={<Loading />}>
      <Card {...props} />
    </Suspense>
  );
}
