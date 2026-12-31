"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useTransition } from "react";
import { useCart } from "@/components/cart";
import { cartDiscountCents, CODE_KEY } from "@/lib/discount";
import { pixelData, trackMeta } from "@/lib/meta-pixel";
import { formatMoney } from "@/lib/money";
import { STATES } from "@/lib/regions";
import { checkCodeAction, checkoutAction } from "./actions";

export function CartView({ currency, countries }: { currency: string; countries: { code: string; name: string }[] }) {
  const { items, ready, setQuantity } = useCart();
  const [country, setCountry] = useState("CA");
  const [state, setState] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [remindMe, setRemindMe] = useState(false);
  const [pending, start] = useTransition();
  const reported = useRef(false);
  const subtotal = items.reduce((s, i) => s + i.priceCents * i.quantity, 0);
  const states = STATES[country];
  const [codeText, setCodeText] = useState("");
  const [discount, setDiscount] = useState<{ code: string; percent: number; minCents: number } | null>(null);
  const [codeError, setCodeError] = useState<string | null>(null);
  const [checking, startCheck] = useTransition();
  // Below the code's minimum nothing comes off yet, but the code stays for when more is added.
  const short = discount ? Math.max(0, discount.minCents - subtotal) : 0;
  const off = discount && !short ? cartDiscountCents(items, discount.percent) : 0;

  function saveCode(code: string | null) {
    try {
      if (code) localStorage.setItem(CODE_KEY, code);
      else localStorage.removeItem(CODE_KEY);
    } catch {}
  }
  function applyCode(code: string) {
    setCodeError(null);
    startCheck(async () => {
      const res = await checkCodeAction(code);
      if ("error" in res) return setCodeError(res.error);
      setDiscount(res);
      setCodeText("");
      saveCode(res.code);
    });
  }
  // The code from the email's link or the pop-up bar.
  useEffect(() => {
    let code: string | null = null;
    try {
      code = localStorage.getItem(CODE_KEY);
    } catch {}
    if (!code) return;
    checkCodeAction(code).then((res) => {
      if (!("error" in res)) return setDiscount(res);
      setCodeText(code);
      setCodeError(res.error);
    }, () => {});
  }, []);

  if (!ready) return <p className="py-16 text-center text-mute">Loading your cart…</p>;
  if (!items.length)
    return (
      <div className="py-16 text-center">
        <p className="text-mute">Your cart is empty.</p>
        <Link href="/collections/all" className="btn-shop mt-6">
          Start shopping
        </Link>
      </div>
    );

  return (
    <div className="grid gap-10 md:grid-cols-[1fr_360px]">
      <ul className="divide-y divide-line">
        {items.map((i) => (
          <li key={i.variantId} className="flex gap-4 py-5">
            <Link href={`/products/${i.handle}`} className="h-24 w-24 shrink-0 overflow-hidden rounded-xl bg-tile">
              {/* eslint-disable-next-line @next/next/no-img-element -- CDN images */}
              {i.imageUrl && <img src={i.imageUrl} alt="" className="h-full w-full object-cover" />}
            </Link>
            <div className="min-w-0 flex-1">
              <Link href={`/products/${i.handle}`} className="font-medium text-bark">
                {i.title}
              </Link>
              {i.variantTitle !== "Default Title" && <div className="text-sm text-mute">{i.variantTitle}</div>}
              <div className="mt-3 flex items-center gap-3">
                <div className="flex items-center rounded-full border border-line">
                  <button type="button" aria-label="One fewer" className="px-3 py-1" onClick={() => setQuantity(i.variantId, i.quantity - 1)}>
                    −
                  </button>
                  <span className="w-6 text-center text-sm">{i.quantity}</span>
                  <button type="button" aria-label="One more" className="px-3 py-1" onClick={() => setQuantity(i.variantId, i.quantity + 1)}>
                    +
                  </button>
                </div>
                <button type="button" className="text-sm text-mute underline" onClick={() => setQuantity(i.variantId, 0)}>
                  Remove
                </button>
              </div>
            </div>
            <div className="text-sm font-medium">{formatMoney(i.priceCents * i.quantity, currency)}</div>
          </li>
        ))}
      </ul>

      <form
        className="shop-panel h-fit space-y-4 p-6"
        onSubmit={(e) => {
          e.preventDefault();
          setError(null);
          // Sent now, not after the wait, so leaving for Stripe can't cut it off. Once, even if checkout is tried again.
          if (!reported.current) trackMeta("InitiateCheckout", pixelData(items, currency));
          reported.current = true;
          start(async () => {
            const res = await checkoutAction({
              lines: items.map((i) => ({ variantId: i.variantId, quantity: i.quantity })),
              country,
              state: states ? state : null,
              remindMe,
              discountCode: discount && !short ? discount.code : null,
            });
            if ("url" in res && res.url) window.location.href = res.url;
            else {
              setError(res.error ?? "Something went wrong.");
              if ("badCode" in res) {
                setDiscount(null);
                saveCode(null);
              }
            }
          });
        }}
      >
        <div className="flex justify-between font-semibold text-bark">
          <span>Subtotal</span>
          <span>{formatMoney(subtotal, currency)}</span>
        </div>
        {discount ? (
          <div className="space-y-2 text-sm">
            <div className="flex justify-between gap-3">
              <span>
                {discount.percent}% off
                <span className="block text-xs text-mute">
                  {discount.code}{" "}
                  <button
                    type="button"
                    className="underline"
                    onClick={() => {
                      setDiscount(null);
                      saveCode(null);
                    }}
                  >
                    Remove
                  </button>
                </span>
              </span>
              {!short && <span>−{formatMoney(off, currency)}</span>}
            </div>
            {short ? (
              <p>Add {formatMoney(short, currency)} more to use this code.</p>
            ) : (
              <div className="flex justify-between text-base font-semibold text-bark">
                <span>Total before shipping</span>
                <span>{formatMoney(subtotal - off, currency)}</span>
              </div>
            )}
          </div>
        ) : (
          <div className="text-sm">
            <label htmlFor="discount-code" className="mb-1 block font-medium">
              Discount code
            </label>
            <div className="flex gap-2">
              <input
                id="discount-code"
                value={codeText}
                onChange={(e) => setCodeText(e.target.value)}
                onKeyDown={(e) => {
                  // Enter applies the code; it must not start the checkout.
                  if (e.key !== "Enter") return;
                  e.preventDefault();
                  if (codeText.trim()) applyCode(codeText);
                }}
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                className="shop-field min-w-0"
              />
              <button type="button" disabled={checking || !codeText.trim()} onClick={() => applyCode(codeText)} className="btn-shop-outline shrink-0 px-5 py-2 disabled:opacity-50">
                {checking ? "Checking…" : "Apply"}
              </button>
            </div>
            {codeError && (
              <p role="alert" className="mt-2 text-sm text-red-700">
                {codeError}
              </p>
            )}
          </div>
        )}
        <label className="block text-sm">
          <span className="mb-1 block font-medium">Shipping to</span>
          <select
            value={country}
            onChange={(e) => {
              setCountry(e.target.value);
              setState("");
            }}
            className="shop-field"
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
            <select required value={state} onChange={(e) => setState(e.target.value)} className="shop-field">
              <option value="">Choose…</option>
              {states.map(([code, name]) => (
                <option key={code} value={code}>
                  {name}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="flex items-start gap-2 text-xs text-mute">
          <input type="checkbox" checked={remindMe} onChange={(e) => setRemindMe(e.target.checked)} className="mt-0.5 h-4 w-4 accent-bark" />
          <span>Email me a reminder if I don&apos;t finish checking out, plus new drops and offers. Unsubscribe any time.</span>
        </label>
        <p className="text-xs text-mute">Shipping is worked out for your country on the next page, where you can also pay in your own currency.</p>
        {error && <p className="rounded-lg bg-red-500/10 p-3 text-sm text-red-700">{error}</p>}
        <button disabled={pending} className="btn-shop w-full py-4">
          {pending ? "Getting shipping prices…" : "Check out"}
        </button>
      </form>
    </div>
  );
}
