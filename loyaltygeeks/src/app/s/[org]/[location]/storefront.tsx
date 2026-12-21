"use client";

import { useActionState, useMemo, useState } from "react";
import { checkout, type CheckoutState } from "../../actions";
import { formatMoney, priceOrder, type LoyaltyRules, type RewardOption } from "@/lib/loyalty";
import { Icon } from "@/components/icons";
import { inputCls } from "@/components/ui";

type Item = { id: string; name: string; description: string | null; priceCents: number };

export function Storefront({
  orgSlug,
  locationSlug,
  groups,
  loyalty,
  rewards,
  payOnline,
  payAtPickup,
  currency,
}: {
  payOnline: boolean;
  payAtPickup: boolean;
  orgSlug: string;
  locationSlug: string;
  groups: { name: string; items: Item[] }[];
  loyalty: LoyaltyRules;
  /** Money-off rewards that can be used on an online order, cheapest first. */
  rewards: RewardOption[];
  currency: string;
}) {
  const [cart, setCart] = useState<Record<string, number>>({});
  const [state, action, pending] = useActionState<CheckoutState, FormData>(checkout, {});
  const all = useMemo(() => new Map(groups.flatMap((g) => g.items).map((i) => [i.id, i])), [groups]);

  const lines = Object.entries(cart)
    .filter(([, q]) => q > 0)
    .map(([id, quantity]) => ({ item: all.get(id)!, quantity }))
    .filter((l) => l.item);
  const totals = priceOrder(
    lines.map((l) => ({ unitPriceCents: l.item.priceCents, quantity: l.quantity })),
    loyalty,
  );
  const add = (id: string, d: number) => setCart((c) => ({ ...c, [id]: Math.max(0, Math.min(50, (c[id] ?? 0) + d)) }));

  const count = lines.reduce((n, l) => n + l.quantity, 0);

  return (
    <div className="mt-6 grid gap-8 pb-24 lg:grid-cols-[1fr_360px] lg:pb-0">
      <div className="min-w-0">
        {groups.length > 1 && (
          <nav className="sticky top-0 z-10 -mx-4 mb-6 flex gap-2 overflow-x-auto bg-slate-50/90 px-4 py-3 backdrop-blur [scrollbar-width:none]">
            {groups.map((g) => (
              <a
                key={g.name}
                href={`#${slug(g.name)}`}
                className="shrink-0 rounded-full bg-white px-4 py-1.5 text-sm font-medium text-slate-700 shadow-sm ring-1 ring-slate-200 hover:text-brand-700 hover:ring-brand-300"
              >
                {g.name}
              </a>
            ))}
          </nav>
        )}
        <div className="space-y-10">
          {groups.length === 0 && <p className="text-slate-500">The menu is coming soon.</p>}
          {groups.map((g) => (
            <section key={g.name} id={slug(g.name)} className="scroll-mt-20">
              <h2 className="mb-4 text-xl font-bold tracking-tight">{g.name}</h2>
              <div className="grid gap-3 sm:grid-cols-2">
                {g.items.map((i) => {
                  const q = cart[i.id] ?? 0;
                  return (
                    <div
                      key={i.id}
                      className={`flex gap-4 rounded-2xl bg-white p-4 shadow-card ring-1 transition ${q ? "ring-brand-400" : "ring-slate-900/5"}`}
                    >
                      <span className="grid h-16 w-16 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-brand-50 to-fuchsia-50 text-xl font-bold text-brand-600">
                        {i.name.trim()[0]?.toUpperCase()}
                      </span>
                      <div className="flex min-w-0 flex-1 flex-col">
                        <div className="font-semibold leading-snug">{i.name}</div>
                        {i.description && <div className="mt-0.5 line-clamp-2 text-sm text-slate-500">{i.description}</div>}
                        <div className="mt-auto flex items-center justify-between pt-2">
                          <span className="font-semibold tabular-nums">{formatMoney(i.priceCents, currency)}</span>
                          <div className="flex items-center gap-2">
                            {q > 0 && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => add(i.id, -1)}
                                  className="grid h-8 w-8 place-items-center rounded-full bg-white text-slate-700 ring-1 ring-slate-300 hover:bg-slate-50"
                                  aria-label={`Remove one ${i.name}`}
                                >
                                  <Icon name="minus" className="h-4 w-4" />
                                </button>
                                <span className="w-4 text-center text-sm font-semibold tabular-nums">{q}</span>
                              </>
                            )}
                            <button
                              type="button"
                              onClick={() => add(i.id, 1)}
                              className="grid h-8 w-8 place-items-center rounded-full bg-brand-600 text-white shadow-sm shadow-brand-600/30 hover:bg-brand-700"
                              aria-label={`Add ${i.name}`}
                            >
                              <Icon name="plus" className="h-4 w-4" />
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      </div>

      <aside id="cart" className="h-fit scroll-mt-4 rounded-3xl bg-white p-5 shadow-card ring-1 ring-slate-900/5 md:p-6 lg:sticky lg:top-4">
        <h2 className="flex items-center gap-2 text-lg font-bold">
          <Icon name="bag" className="h-5 w-5 text-brand-600" /> Your order
        </h2>
        {lines.length === 0 ? (
          <div className="mt-4 rounded-2xl bg-slate-50 p-6 text-center text-sm text-slate-500">
            Add something from the menu to get started.
          </div>
        ) : (
          <form action={action} className="mt-4 space-y-4">
            <ul className="space-y-2 text-sm">
              {lines.map((l) => (
                <li key={l.item.id} className="flex justify-between gap-2">
                  <span>
                    <span className="font-semibold text-brand-700">{l.quantity}×</span> {l.item.name}
                  </span>
                  <span className="tabular-nums">{formatMoney(l.item.priceCents * l.quantity, currency)}</span>
                </li>
              ))}
            </ul>
            <div className="space-y-1 border-t border-slate-100 pt-3 text-sm">
              <div className="flex justify-between text-slate-600">
                <span>Subtotal</span>
                <span className="tabular-nums">{formatMoney(totals.subtotalCents, currency)}</span>
              </div>
              {totals.taxCents > 0 && (
                <div className="flex justify-between text-slate-500">
                  <span>Tax</span>
                  <span className="tabular-nums">{formatMoney(totals.taxCents, currency)}</span>
                </div>
              )}
              <div className="flex justify-between pt-1 text-base font-bold">
                <span>Total</span>
                <span className="tabular-nums">{formatMoney(totals.totalCents, currency)}</span>
              </div>
            </div>
            <div className="flex items-center gap-2 rounded-xl bg-emerald-50 px-3 py-2 text-sm font-medium text-emerald-800 ring-1 ring-emerald-200">
              <Icon name="gift" className="h-4 w-4" /> You&apos;ll earn {totals.pointsEarned} points
            </div>

            <input type="hidden" name="orgSlug" value={orgSlug} />
            <input type="hidden" name="locationSlug" value={locationSlug} />
            <input
              type="hidden"
              name="items"
              value={JSON.stringify(lines.map((l) => ({ menuItemId: l.item.id, quantity: l.quantity })))}
            />
            <input name="name" required placeholder="Name for pickup" className={inputCls} />
            <input name="phone" type="tel" placeholder="Phone" className={inputCls} />
            <input name="email" type="email" placeholder="Email" className={inputCls} />
            <label className="block text-xs text-slate-500">
              Birthday (optional, for a birthday treat)
              <input name="birthday" type="date" className={`${inputCls} mt-1`} />
            </label>
            <textarea name="notes" placeholder="Notes for the kitchen" rows={2} className={inputCls} />
            <label className="block text-sm text-slate-700">
              Use a reward (if you have enough points)
              <select name="reward" defaultValue="" className={`${inputCls} mt-1`}>
                <option value="">Save my points</option>
                {rewards.map((r) => (
                  <option key={r.id ?? "standard"} value={r.id ?? "standard"}>
                    {r.label} ({r.cost.toLocaleString("en-US")} points)
                  </option>
                ))}
              </select>
            </label>
            <label className="flex items-start gap-2.5 text-sm text-slate-700">
              <input type="checkbox" name="optIn" className="mt-0.5 h-4 w-4 accent-brand-600" />
              <span>Send me offers and birthday rewards. You can opt out any time.</span>
            </label>
            {payOnline && payAtPickup ? (
              <fieldset className="grid grid-cols-2 gap-2 text-sm">
                <legend className="col-span-2 mb-2 font-medium">Payment</legend>
                <label className="flex cursor-pointer items-center gap-2 rounded-xl p-3 ring-1 ring-slate-200 has-checked:bg-brand-50 has-checked:ring-brand-400">
                  <input type="radio" name="paymentMethod" value="card" defaultChecked className="accent-brand-600" /> Pay now
                </label>
                <label className="flex cursor-pointer items-center gap-2 rounded-xl p-3 ring-1 ring-slate-200 has-checked:bg-brand-50 has-checked:ring-brand-400">
                  <input type="radio" name="paymentMethod" value="pay_at_pickup" className="accent-brand-600" /> At pickup
                </label>
              </fieldset>
            ) : (
              <input type="hidden" name="paymentMethod" value={payOnline ? "card" : "pay_at_pickup"} />
            )}
            {state.error && <p className="rounded-xl bg-red-50 p-3 text-sm text-red-700 ring-1 ring-red-200">{state.error}</p>}
            <button
              disabled={pending}
              className="flex w-full items-center justify-between rounded-xl bg-brand-600 px-5 py-3.5 font-semibold text-white shadow-lg shadow-brand-600/30 hover:bg-brand-700 disabled:opacity-50"
            >
              <span>{pending ? "Placing order…" : "Place pickup order"}</span>
              <span className="tabular-nums">{formatMoney(totals.totalCents, currency)}</span>
            </button>
            <p className="text-center text-xs text-slate-500">
              {payOnline ? "Card payments are processed securely by Stripe." : "Pay when you pick up."}
            </p>
          </form>
        )}
      </aside>

      {count > 0 && (
        <a
          href="#cart"
          className="fixed inset-x-4 bottom-4 z-20 flex items-center justify-between rounded-2xl bg-slate-900 px-5 py-4 font-semibold text-white shadow-2xl lg:hidden"
        >
          <span className="flex items-center gap-2">
            <span className="grid h-6 min-w-6 place-items-center rounded-full bg-brand-500 px-1.5 text-xs">{count}</span>
            View order
          </span>
          <span className="tabular-nums">{formatMoney(totals.totalCents, currency)}</span>
        </a>
      )}
    </div>
  );
}

function slug(s: string) {
  return "cat-" + s.toLowerCase().replace(/[^a-z0-9]+/g, "-");
}
