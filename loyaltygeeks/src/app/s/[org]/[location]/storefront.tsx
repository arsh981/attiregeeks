"use client";

import { useActionState, useMemo, useState } from "react";
import { checkout, type CheckoutState } from "../../actions";
import { formatMoney, priceOrder, type LoyaltyRules } from "@/lib/loyalty";

type Item = { id: string; name: string; description: string | null; priceCents: number };

export function Storefront({
  orgSlug,
  locationSlug,
  groups,
  loyalty,
  payOnline,
  payAtPickup,
}: {
  payOnline: boolean;
  payAtPickup: boolean;
  orgSlug: string;
  locationSlug: string;
  groups: { name: string; items: Item[] }[];
  loyalty: LoyaltyRules;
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

  return (
    <div className="mt-6 grid gap-6 md:grid-cols-3">
      <div className="space-y-8 md:col-span-2">
        {groups.length === 0 && <p className="text-slate-500">The menu is coming soon.</p>}
        {groups.map((g) => (
          <section key={g.name}>
            <h2 className="mb-3 text-lg font-semibold">{g.name}</h2>
            <div className="grid gap-3 sm:grid-cols-2">
              {g.items.map((i) => (
                <div key={i.id} className="flex justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                  <div>
                    <div className="font-medium">{i.name}</div>
                    {i.description && <div className="text-sm text-slate-500">{i.description}</div>}
                    <div className="mt-1 text-sm font-semibold">{formatMoney(i.priceCents)}</div>
                  </div>
                  <div className="flex items-center gap-2 self-end">
                    {cart[i.id] ? (
                      <>
                        <button type="button" onClick={() => add(i.id, -1)} className="h-8 w-8 rounded-full border border-slate-300" aria-label={`Remove one ${i.name}`}>
                          −
                        </button>
                        <span className="w-4 text-center">{cart[i.id]}</span>
                      </>
                    ) : null}
                    <button type="button" onClick={() => add(i.id, 1)} className="h-8 w-8 rounded-full bg-indigo-600 text-white" aria-label={`Add ${i.name}`}>
                      +
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        ))}
      </div>

      <aside className="h-fit rounded-xl border border-slate-200 bg-white p-5 shadow-sm md:sticky md:top-4">
        <h2 className="font-semibold">Your order</h2>
        {lines.length === 0 ? (
          <p className="mt-2 text-sm text-slate-500">Add something from the menu.</p>
        ) : (
          <form action={action} className="mt-3 space-y-3">
            <ul className="space-y-1 text-sm">
              {lines.map((l) => (
                <li key={l.item.id} className="flex justify-between">
                  <span>
                    {l.quantity} × {l.item.name}
                  </span>
                  <span>{formatMoney(l.item.priceCents * l.quantity)}</span>
                </li>
              ))}
            </ul>
            <div className="space-y-1 border-t border-slate-100 pt-2 text-sm">
              <div className="flex justify-between">
                <span>Subtotal</span>
                <span>{formatMoney(totals.subtotalCents)}</span>
              </div>
              {totals.taxCents > 0 && (
                <div className="flex justify-between text-slate-500">
                  <span>Tax</span>
                  <span>{formatMoney(totals.taxCents)}</span>
                </div>
              )}
              <div className="flex justify-between font-semibold">
                <span>Total</span>
                <span>{formatMoney(totals.totalCents)}</span>
              </div>
              <div className="text-emerald-700">You&apos;ll earn {totals.pointsEarned} points</div>
            </div>

            <input type="hidden" name="orgSlug" value={orgSlug} />
            <input type="hidden" name="locationSlug" value={locationSlug} />
            <input
              type="hidden"
              name="items"
              value={JSON.stringify(lines.map((l) => ({ menuItemId: l.item.id, quantity: l.quantity })))}
            />
            <input name="name" required placeholder="Name for pickup" className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
            <input name="phone" type="tel" placeholder="Phone" className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
            <input name="email" type="email" placeholder="Email" className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
            <label className="block text-xs text-slate-500">
              Birthday (optional, for a birthday treat)
              <input name="birthday" type="date" className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
            </label>
            <textarea name="notes" placeholder="Notes for the kitchen" rows={2} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" name="redeemReward" className="mt-1" />
              <span>
                Use a reward if I have one ({loyalty.rewardThreshold} points = {formatMoney(loyalty.rewardValueCents)} off)
              </span>
            </label>
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" name="optIn" className="mt-1" />
              <span>Send me offers and birthday rewards. You can opt out any time.</span>
            </label>
            {payOnline && payAtPickup ? (
              <fieldset className="space-y-1 text-sm">
                <legend className="mb-1 font-medium">Payment</legend>
                <label className="flex items-center gap-2">
                  <input type="radio" name="paymentMethod" value="card" defaultChecked /> Pay now by card
                </label>
                <label className="flex items-center gap-2">
                  <input type="radio" name="paymentMethod" value="pay_at_pickup" /> Pay at pickup
                </label>
              </fieldset>
            ) : (
              <input type="hidden" name="paymentMethod" value={payOnline ? "card" : "pay_at_pickup"} />
            )}
            {state.error && <p className="rounded bg-red-50 p-2 text-sm text-red-700">{state.error}</p>}
            <button disabled={pending} className="w-full rounded-lg bg-indigo-600 py-2.5 font-medium text-white disabled:opacity-50">
              {pending ? "Placing order…" : "Place pickup order"}
            </button>
            <p className="text-center text-xs text-slate-500">
              {payOnline ? "Card payments are processed securely by Stripe." : "Pay when you pick up."}
            </p>
          </form>
        )}
      </aside>
    </div>
  );
}
