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
  const [remindMe, setRemindMe] = useState(false);
  const [pending, start] = useTransition();
  const subtotal = items.reduce((s, i) => s + i.priceCents * i.quantity, 0);
  const states = STATES[country];

  if (!ready) return <p className="py-16 text-center text-white/60">Loading your cart…</p>;
  if (!items.length)
    return (
      <div className="py-16 text-center">
        <p className="text-white/60">Your cart is empty.</p>
        <Link href="/collections/all" className="btn-neon mt-6">
          Start shopping
        </Link>
      </div>
    );

  return (
    <div className="grid gap-10 md:grid-cols-[1fr_360px]">
      <ul className="divide-y divide-white/10">
        {items.map((i) => (
          <li key={i.variantId} className="flex gap-4 py-5">
            <Link href={`/products/${i.handle}`} className="h-24 w-24 shrink-0 overflow-hidden rounded-xl bg-[#dfe6ff]">
              {/* eslint-disable-next-line @next/next/no-img-element -- CDN images */}
              {i.imageUrl && <img src={i.imageUrl} alt="" className="h-full w-full object-cover" />}
            </Link>
            <div className="min-w-0 flex-1">
              <Link href={`/products/${i.handle}`} className="font-medium text-white">
                {i.title}
              </Link>
              {i.variantTitle !== "Default Title" && <div className="text-sm text-white/60">{i.variantTitle}</div>}
              <div className="mt-3 flex items-center gap-3">
                <div className="flex items-center rounded-full border border-white/25">
                  <button type="button" aria-label="One fewer" className="px-3 py-1" onClick={() => setQuantity(i.variantId, i.quantity - 1)}>
                    −
                  </button>
                  <span className="w-6 text-center text-sm">{i.quantity}</span>
                  <button type="button" aria-label="One more" className="px-3 py-1" onClick={() => setQuantity(i.variantId, i.quantity + 1)}>
                    +
                  </button>
                </div>
                <button type="button" className="text-sm text-white/60 underline" onClick={() => setQuantity(i.variantId, 0)}>
                  Remove
                </button>
              </div>
            </div>
            <div className="text-sm font-medium">{formatMoney(i.priceCents * i.quantity, currency)}</div>
          </li>
        ))}
      </ul>

      <form
        className="panel-neon h-fit space-y-4 p-6"
        onSubmit={(e) => {
          e.preventDefault();
          setError(null);
          start(async () => {
            const res = await checkoutAction({
              lines: items.map((i) => ({ variantId: i.variantId, quantity: i.quantity })),
              country,
              state: states ? state : null,
              remindMe,
            });
            if ("url" in res && res.url) window.location.href = res.url;
            else setError(res.error ?? "Something went wrong.");
          });
        }}
      >
        <div className="flex justify-between font-semibold text-white">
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
            className="field-dark"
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
            <select required value={state} onChange={(e) => setState(e.target.value)} className="field-dark">
              <option value="">Choose…</option>
              {states.map(([code, name]) => (
                <option key={code} value={code}>
                  {name}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="flex items-start gap-2 text-xs text-white/75">
          <input type="checkbox" checked={remindMe} onChange={(e) => setRemindMe(e.target.checked)} className="mt-0.5 h-4 w-4 accent-[#4fc3ff]" />
          <span>Email me a reminder if I don&apos;t finish checking out, plus new drops and offers. Unsubscribe any time.</span>
        </label>
        <p className="text-xs text-white/60">Shipping is worked out for your country on the next page, where you can also pay in your own currency.</p>
        {error && <p className="rounded-lg bg-red-500/10 p-3 text-sm text-red-300">{error}</p>}
        <button disabled={pending} className="btn-neon w-full py-4">
          {pending ? "Getting shipping prices…" : "Check out"}
        </button>
      </form>
    </div>
  );
}
