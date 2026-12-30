import Link from "next/link";
import { Suspense } from "react";
import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { Icon } from "@/components/icons";
import { PendingButton } from "@/components/pending-button";
import { TakeBack } from "@/components/take-back";
import { cx } from "@/components/ui";
import { flashFrom } from "@/lib/forms";
import { isScannerApp } from "@/lib/scanner-app";
import { formatMoney, rewardOptions, tierFor, withBonusPct } from "@/lib/loyalty";
import { getRewards } from "@/server/customers";
import { earnBonusPct, getCardExtras, getFeatures, shortDate } from "@/server/features";
import { ACTION_LABELS, hoursSinceLastVisit, listActivity, listGiftCards, reviewAskStatus } from "@/server/staff";
import { isUuid } from "@/server/wallet";
import { addCredit, addPurchase, applyBirthday, applyOffer, askReview, checkIn, redeem, redeemStamps, sellGift, sellVip, spendCredit, takeBack } from "../../actions";
import { scannerContext } from "../../auth";
import { CardNotFound, Loading, ScannerFrame } from "../../shell";
import { CheckInForm, Panels, PurchaseForm, SubmitButton, Toast } from "../../ui";

const field =
  "w-full rounded-2xl bg-white/[0.06] px-4 py-3.5 text-[15px] ring-1 ring-white/10 placeholder:text-white/35 focus:ring-2 focus:ring-brand-400 focus:outline-none";

const extraRow = "flex items-center gap-3 rounded-2xl bg-white/[0.06] p-3.5 ring-1 ring-white/10";

async function Customer({ params, searchParams }: PageProps<"/scanner/c/[id]">) {
  const { id } = await params;
  const here = `/scanner/c/${id}`;
  const ctx = await scannerContext(here);
  const { auth, isManager } = ctx;
  if (!isUuid(id)) return <CardNotFound ctx={ctx} here={here} card={{ customerId: id }} />;
  const [c] = await db
    .select()
    .from(schema.customers)
    .where(and(eq(schema.customers.id, id), eq(schema.customers.orgId, auth.org.id)));
  if (!c) return <CardNotFound ctx={ctx} here={here} card={{ customerId: id }} />;
  const sp = await searchParams;
  const flash = flashFrom(sp);
  const org = auth.org;
  const app = await isScannerApp();
  const [rewards, review, recent, lastVisit, gifts, extras, features, bonusPct] = await Promise.all([
    getRewards(org.id),
    reviewAskStatus(org.id, c.id),
    listActivity({ orgId: org.id, customerId: c.id, limit: 5 }),
    hoursSinceLastVisit(org.id, c.id),
    listGiftCards(org.id, { customerId: c.id, limit: 10 }),
    getCardExtras(org, c),
    getFeatures(org.id),
    earnBonusPct(db, org, c),
  ]);
  const t = tierFor(c.lifetimePoints, org.tiers);
  const name = c.name || c.phone || c.email || "Customer";
  const first = c.name?.split(" ")[0] ?? "them";
  const options = rewardOptions(org, rewards);
  const nextReward = options.find((o) => o.cost > c.pointsBalance);
  const progress = t.next ? Math.min(100, Math.round(((c.lifetimePoints - (t.tier?.minPoints ?? 0)) / (t.next.minPoints - (t.tier?.minPoints ?? 0))) * 100)) : 100;

  const hoursSinceVisit = lastVisit ?? Infinity;
  const visitBlocked =
    org.visitCooldownHours > 0 && hoursSinceVisit < org.visitCooldownHours
      ? `Checked in ${hoursSinceVisit < 1 ? `${Math.max(1, Math.round(hoursSinceVisit * 60))} min` : `${Math.floor(hoursSinceVisit)} h`} ago. Next check-in in ${Math.ceil(org.visitCooldownHours - hoursSinceVisit)} h`
      : null;
  const giftBalance = gifts.filter((g) => !g.card.disabledAt).reduce((s, g) => s + g.card.balanceCents, 0);
  const showAsk = sp.ask === "1" && org.scannerReviewPrompt && review.ok;

  const tabs = [
    { key: "purchase", label: "Purchase", icon: "receipt" as const },
    ...(org.visitPoints > 0 ? [{ key: "visit", label: "Check in", icon: "tap" as const }] : []),
    { key: "redeem", label: "Redeem", icon: "gift" as const },
    { key: "wallet", label: "Credit", icon: "wallet" as const },
  ];

  return (
    <ScannerFrame ctx={ctx} here={here}>
      <Toast {...flash} />
      <Link href={app ? "/scanner?scan=1" : "/scanner"} className="-mb-2 flex items-center gap-1 text-sm text-white/60">
        <Icon name="arrowLeft" className="h-4 w-4" /> Scan another card
      </Link>

      <div className="bg-brand-gradient card-sheen animate-pop rounded-[28px] p-5 shadow-2xl shadow-fuchsia-950/40 ring-1 ring-white/20">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="truncate text-lg font-semibold">{name}</div>
            <div className="text-xs text-white/70">
              {c.visitCount} visit{c.visitCount === 1 ? "" : "s"} · {formatMoney(c.totalSpentCents, auth.org.currency)} spent
            </div>
          </div>
          {t.tier && (
            <span className="shrink-0 rounded-full bg-white/20 px-3 py-1 text-[11px] font-bold tracking-wider uppercase ring-1 ring-white/30 backdrop-blur">
              {t.tier.name}
            </span>
          )}
        </div>
        <div className="mt-5 text-[11px] font-medium tracking-[0.18em] text-white/70 uppercase">Points balance</div>
        <div className="text-5xl font-bold tracking-tight tabular-nums">{c.pointsBalance.toLocaleString("en-US")}</div>
        {(t.next || nextReward) && (
          <div className="mt-4">
            <div className="h-1.5 overflow-hidden rounded-full bg-white/20">
              <div className="h-full rounded-full bg-white" style={{ width: `${t.next ? progress : Math.min(100, (c.pointsBalance / (nextReward?.cost || 1)) * 100)}%` }} />
            </div>
            <div className="mt-1.5 text-xs text-white/75">
              {t.next
                ? `${t.toNext.toLocaleString("en-US")} pts to ${t.next.name}`
                : nextReward && `${(nextReward.cost - c.pointsBalance).toLocaleString("en-US")} pts to ${nextReward.label}`}
              {bonusPct > 0 && ` · earning +${bonusPct}%`}
            </div>
          </div>
        )}
        {(c.creditCents > 0 || giftBalance > 0) && (
          <div className="mt-4 flex gap-2 text-xs">
            {c.creditCents > 0 && <span className="rounded-full bg-black/20 px-2.5 py-1">Credit {formatMoney(c.creditCents, auth.org.currency)}</span>}
            {giftBalance > 0 && <span className="rounded-full bg-black/20 px-2.5 py-1">Gift cards {formatMoney(giftBalance, auth.org.currency)}</span>}
          </div>
        )}
      </div>

      {showAsk && (
        <form action={askReview} className="animate-pop flex items-center gap-3 rounded-2xl bg-amber-300/10 p-3.5 ring-1 ring-amber-200/30">
          <input type="hidden" name="id" value={c.id} />
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-amber-300/20 text-amber-200">
            <Icon name="star" className="h-5 w-5" />
          </span>
          <div className="min-w-0 flex-1 text-sm">
            <div className="font-semibold">Ask {first} for a review?</div>
            <div className="text-xs text-white/60">We&apos;ll {review.channel} a 10-second review link</div>
          </div>
          <div className="w-24">
            <SubmitButton variant="white" className="py-2.5 text-sm">
              Send
            </SubmitButton>
          </div>
        </form>
      )}

      {extras.boost?.now && (
        <div className="flex items-center gap-2 rounded-2xl bg-amber-300/10 px-4 py-3 text-sm font-semibold text-amber-200 ring-1 ring-amber-200/30">
          <Icon name="zap" className="h-4 w-4" /> {features.double_points.config.multiplier}x points right now
        </div>
      )}

      {(extras.birthday?.ready || !!extras.offers?.length || extras.stamps || extras.vip) && (
        <div className="space-y-2">
          {extras.birthday?.ready && (
            <form action={applyBirthday} className={extraRow}>
              <input type="hidden" name="id" value={c.id} />
              <Icon name="gift" className="h-5 w-5 shrink-0 text-amber-300" />
              <div className="min-w-0 flex-1 text-sm">
                <div className="font-semibold">Birthday today: {extras.birthday.percent}% off</div>
                <div className="text-xs text-white/60">Today only, once. Take it off at your till.</div>
              </div>
              <div className="w-24 shrink-0">
                <SubmitButton variant="white" className="py-2.5 text-sm">
                  Use
                </SubmitButton>
              </div>
            </form>
          )}
          {extras.offers?.map((o) => (
            <form key={o.id} action={applyOffer} className={extraRow}>
              <input type="hidden" name="id" value={c.id} />
              <input type="hidden" name="offerId" value={o.id} />
              <Icon name="message" className="h-5 w-5 shrink-0 text-emerald-300" />
              <div className="min-w-0 flex-1 text-sm">
                <div className="font-semibold">{o.title}</div>
                <div className="text-xs text-white/60">
                  {o.body && `${o.body} · `}Until {shortDate(o.expiresAt)}. Take it off at your till.
                </div>
              </div>
              <div className="w-24 shrink-0">
                <SubmitButton variant="white" className="py-2.5 text-sm">
                  Use
                </SubmitButton>
              </div>
            </form>
          ))}
          {extras.stamps && (
            <form action={redeemStamps} className={extraRow}>
              <input type="hidden" name="id" value={c.id} />
              <Icon name="check" className="h-5 w-5 shrink-0 text-brand-200" />
              <div className="min-w-0 flex-1 text-sm">
                <div className="font-semibold">
                  {extras.stamps.have} of {extras.stamps.needed} stamps
                </div>
                <div className="text-xs text-white/60">{extras.stamps.ready ? `${extras.stamps.reward} ready` : `Reward: ${extras.stamps.reward}`}</div>
              </div>
              {extras.stamps.ready > 0 && (
                <div className="w-24 shrink-0">
                  <SubmitButton variant="white" className="py-2.5 text-sm">
                    Redeem
                  </SubmitButton>
                </div>
              )}
            </form>
          )}
          {extras.vip && (extras.vip.expiresAt || isManager) && (
            <form action={sellVip} className={extraRow}>
              <input type="hidden" name="id" value={c.id} />
              <Icon name="star" className="h-5 w-5 shrink-0 text-amber-300" />
              <div className="min-w-0 flex-1 text-sm">
                <div className="font-semibold">{extras.vip.expiresAt ? `${extras.vip.name} until ${shortDate(extras.vip.expiresAt)}` : `${extras.vip.name} membership`}</div>
                <div className="text-xs text-white/60">
                  {extras.vip.perk ? `${extras.vip.perk}. ` : ""}
                  {isManager && `${formatMoney(features.vip.config.priceCents, org.currency)} for ${features.vip.config.days} days. Take payment first.`}
                </div>
              </div>
              {isManager && (
                <div className="w-24 shrink-0">
                  <SubmitButton variant="glass" className="py-2.5 text-sm">
                    {extras.vip.expiresAt ? "Renew" : "Start"}
                  </SubmitButton>
                </div>
              )}
            </form>
          )}
        </div>
      )}

      <Panels tabs={tabs} initial={typeof sp.tab === "string" ? sp.tab : undefined}>
        {{
          purchase: (
            <PurchaseForm
              key={flash.id ?? "p"}
              action={addPurchase}
              customerId={c.id}
              label={name}
              clientRef={randomUUID()}
              rules={{ pointsPerDollar: org.pointsPerDollar, bonusPct, currency: org.currency }}
              requireReceipt={org.requireReceiptPhoto}
            />
          ),
          visit: (
            <CheckInForm
              action={checkIn}
              customerId={c.id}
              label={name}
              clientRef={randomUUID()}
              points={withBonusPct(org.visitPoints, bonusPct)}
              blockedReason={visitBlocked}
            />
          ),
          redeem: (
            <div className="space-y-2">
              {options.map((o) => {
                const can = o.cost <= c.pointsBalance;
                return (
                  <form key={o.id || "standard"} action={redeem}>
                    <input type="hidden" name="id" value={c.id} />
                    <input type="hidden" name="rewardId" value={o.id ?? ""} />
                    <input type="hidden" name="label" value={o.label} />
                    <PendingButton look="row"
                      disabled={!can}
                      className={cx(
                        "relative flex w-full items-center gap-3 overflow-hidden rounded-2xl p-4 text-left ring-1 transition active:scale-[0.99]",
                        can ? "bg-white/[0.08] ring-white/15 hover:bg-white/[0.12]" : "bg-white/[0.03] text-white/40 ring-white/5",
                      )}
                    >
                      {!can && <span className="absolute inset-y-0 left-0 bg-white/[0.04]" style={{ width: `${Math.min(100, (c.pointsBalance / o.cost) * 100)}%` }} />}
                      <span className={cx("relative grid h-10 w-10 place-items-center rounded-xl", can ? "bg-brand-gradient" : "bg-white/5")}>
                        <Icon name="gift" className="h-5 w-5" />
                      </span>
                      <span className="relative flex-1">
                        <span className="block font-semibold">{o.label}</span>
                        <span className="block text-xs text-white/50">
                          {can ? "Tap to redeem" : `${(o.cost - c.pointsBalance).toLocaleString("en-US")} more points`}
                        </span>
                      </span>
                      <span className="relative text-sm font-semibold tabular-nums">{o.cost.toLocaleString("en-US")} pts</span>
                    </PendingButton>
                  </form>
                );
              })}
            </div>
          ),
          wallet: (
            <div className="space-y-3">
              <div className="rounded-2xl bg-white/5 p-4 ring-1 ring-white/10">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-xs font-medium tracking-wide text-white/50 uppercase">Store credit</div>
                    <div className="text-3xl font-semibold tabular-nums">{formatMoney(c.creditCents, auth.org.currency)}</div>
                  </div>
                  <Icon name="wallet" className="h-8 w-8 text-white/20" />
                </div>
                {c.creditCents > 0 && (
                  <form action={spendCredit} className="mt-3 flex gap-2">
                    <input type="hidden" name="id" value={c.id} />
                    <input name="amount" inputMode="decimal" required placeholder="Amount to use" className={field} />
                    <div className="w-28 shrink-0">
                      <SubmitButton variant="white">Use</SubmitButton>
                    </div>
                  </form>
                )}
                {isManager && (
                  <details className="group mt-3">
                    <summary className="cursor-pointer list-none text-sm font-medium text-brand-200">+ Add store credit</summary>
                    <form action={addCredit} className="mt-3 space-y-2">
                      <input type="hidden" name="id" value={c.id} />
                      <input name="amount" inputMode="decimal" required placeholder="Amount, e.g. 5.00" className={field} />
                      <input name="note" placeholder="Reason (e.g. wrong order)" className={field} />
                      <SubmitButton variant="glass">Add credit</SubmitButton>
                    </form>
                  </details>
                )}
              </div>
              <div className="rounded-2xl bg-white/5 p-4 ring-1 ring-white/10">
                <div className="text-xs font-medium tracking-wide text-white/50 uppercase">Gift cards</div>
                {gifts.length > 0 ? (
                  <ul className="mt-2 divide-y divide-white/10">
                    {gifts.map(({ card }) => (
                      <li key={card.id}>
                        <Link href={`/scanner/g/${card.code}`} className="flex items-center justify-between py-2.5 text-sm">
                          <span className="font-mono tracking-wider text-white/80">{card.code}</span>
                          <span className={cx("font-semibold tabular-nums", card.disabledAt && "text-white/30 line-through")}>{formatMoney(card.balanceCents, auth.org.currency)}</span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-1 text-sm text-white/50">None yet.</p>
                )}
                <form action={sellGift} className="mt-3 flex gap-2">
                  <input type="hidden" name="customerId" value={c.id} />
                  <input name="amount" inputMode="decimal" required placeholder="Sell a gift card: $" className={field} />
                  <div className="w-28 shrink-0">
                    <SubmitButton variant="white">Sell</SubmitButton>
                  </div>
                </form>
              </div>
            </div>
          ),
        }}
      </Panels>

      {!showAsk && (
        <form action={askReview} className="flex items-center gap-3 rounded-2xl bg-white/[0.04] p-3.5 ring-1 ring-white/10">
          <input type="hidden" name="id" value={c.id} />
          <Icon name="star" className="h-5 w-5 shrink-0 text-amber-300" />
          <div className="min-w-0 flex-1 text-sm">
            <div className="font-medium">Ask for a review</div>
            <div className="truncate text-xs text-white/50">{review.ok ? `Sends a review link by ${review.channel}` : review.reason}</div>
          </div>
          <div className="w-24">
            <SubmitButton variant="glass" className="py-2.5 text-sm" disabled={!review.ok}>
              Send
            </SubmitButton>
          </div>
        </form>
      )}

      {recent.length > 0 && (
        <div>
          <div className="mb-2 text-xs font-medium tracking-wide text-white/40 uppercase">Recent at the counter</div>
          <ul className="divide-y divide-white/5 rounded-2xl bg-white/[0.03] ring-1 ring-white/10">
            {recent.map((a) => (
              <li key={a.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
                <div className="min-w-0">
                  <div className="truncate">{ACTION_LABELS[a.action]}</div>
                  <div className="truncate text-xs text-white/40">
                    {a.createdAt.toLocaleDateString("en-US", { month: "short", day: "numeric" })} · {a.staffName ?? "Team"} · {a.locationName ?? ""}
                  </div>
                </div>
                {a.status === "reversed" ? (
                  <span className="ml-auto shrink-0 text-xs text-white/50">Taken back</span>
                ) : (
                  isManager &&
                  (a.action === "purchase" || a.action === "visit") &&
                  (!auth.locationScope || a.locationId === auth.locationScope) && (
                    <div className="ml-auto shrink-0">
                      <TakeBack action={takeBack} fields={{ id: c.id, actionId: a.id }} points={a.points} dark />
                    </div>
                  )
                )}
                <span className={cx("shrink-0 font-semibold tabular-nums", a.status === "reversed" ? "text-white/40 line-through" : a.points < 0 ? "text-rose-300" : "text-emerald-300")}>
                  {a.points ? `${a.points > 0 ? "+" : ""}${a.points.toLocaleString("en-US")} pts` : a.amountCents ? formatMoney(Math.abs(a.amountCents), auth.org.currency) : ""}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </ScannerFrame>
  );
}

export default function ScannerCustomerPage(props: PageProps<"/scanner/c/[id]">) {
  return (
    <Suspense fallback={<Loading />}>
      <Customer {...props} />
    </Suspense>
  );
}
