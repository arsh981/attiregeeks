"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { useCart } from "@/components/cart";
import { formatMoney } from "@/lib/money";
import { STATES } from "@/lib/regions";
import { checkoutAction } from "./actions";

export function CartView({ currency, countries }: { currency: string; countries: { code: string; name: string }[] }) {
  const { items, ready, setQuantity } = useCart();
  const [country, setCountry] = useState("CA");
  const [state, setState] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const subtotal = items.reduce((s, i) => s + i.priceCents * i.quantity, 0);
  const states = STATES[country];

  if (!ready) return <p className="py-16 text-center text-neutral-500">Loading your cart…</p>;
  if (!items.length)
    return (
      <div className="py-16 text-center">
        <p className="text-neutral-500">Your cart is empty.</p>
        <Link href="/collections/all" className="mt-6 inline-block rounded-full bg-ink px-6 py-3 text-sm font-semibold text-white">
          Start shopping
        </Link>
      </div>
    );

  return (
    <div className="grid gap-10 md:grid-cols-[1fr_360px]">
      <ul className="divide-y divide-black/5">
        {items.map((i) => (
          <li key={i.variantId} className="flex gap-4 py-5">
            <Link href={`/products/${i.handle}`} className="h-24 w-24 shrink-0 overflow-hidden rounded-xl bg-neutral-100">
              {/* eslint-disable-next-line @next/next/no-img-element -- CDN images */}
              {i.imageUrl && <img src={i.imageUrl} alt="" className="h-full w-full object-cover" />}
            </Link>
            <div className="min-w-0 flex-1">
              <Link href={`/products/${i.handle}`} className="font-medium">
                {i.title}
              </Link>
              {i.variantTitle !== "Default Title" && <div className="text-sm text-neutral-500">{i.variantTitle}</div>}
              <div className="mt-3 flex items-center gap-3">
                <div className="flex items-center rounded-full border border-black/15">
                  <button type="button" aria-label="One fewer" className="px-3 py-1" onClick={() => setQuantity(i.variantId, i.quantity - 1)}>
                    −
                  </button>
                  <span className="w-6 text-center text-sm">{i.quantity}</span>
                  <button type="button" aria-label="One more" className="px-3 py-1" onClick={() => setQuantity(i.variantId, i.quantity + 1)}>
                    +
                  </button>
                </div>
                <button type="button" className="text-sm text-neutral-500 underline" onClick={() => setQuantity(i.variantId, 0)}>
                  Remove
                </button>
              </div>
            </div>
            <div className="text-sm font-medium">{formatMoney(i.priceCents * i.quantity, currency)}</div>
          </li>
        ))}
      </ul>

      <form
        className="h-fit space-y-4 rounded-3xl bg-neutral-50 p-6"
        onSubmit={(e) => {
          e.preventDefault();
          setError(null);
          start(async () => {
            const res = await checkoutAction({
              lines: items.map((i) => ({ variantId: i.variantId, quantity: i.quantity })),
              country,
              state: states ? state : null,
            });
            if ("url" in res && res.url) window.location.href = res.url;
            else setError(res.error ?? "Something went wrong.");
          });
        }}
      >
        <div className="flex justify-between font-semibold">
          <span>Subtotal</span>
          <span>{formatMoney(subtotal, currency)}</span>
        </div>
        <label className="block text-sm">
          <span className="mb-1 block font-medium">Shipping to</span>
          <select
            value={country}
            onChange={(e) => {
              setCountry(e.target.value);
              setState("");
            }}
            className="w-full rounded-xl border border-black/15 bg-white px-3 py-2.5"
          >
            {countries.map((c) => (
              <option key={c.code} value={c.code}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        {states && (
          <label className="block text-sm">
            <span className="mb-1 block font-medium">{country === "CA" ? "Province" : "State"}</span>
            <select required value={state} onChange={(e) => setState(e.target.value)} className="w-full rounded-xl border border-black/15 bg-white px-3 py-2.5">
              <option value="">Choose…</option>
              {states.map(([code, name]) => (
                <option key={code} value={code}>
                  {name}
                </option>
              ))}
            </select>
          </label>
        )}
        <p className="text-xs text-neutral-500">Shipping is worked out for your country on the next page, where you can also pay in your own currency.</p>
        {error && <p className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}
        <button disabled={pending} className="w-full rounded-full bg-ink px-6 py-4 font-semibold text-white hover:bg-black/80 disabled:opacity-60">
          {pending ? "Getting shipping prices…" : "Check out"}
        </button>
      </form>
    </div>
  );
}
