"use client";

import { useActionState, useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { claimOfferAction } from "@/app/(shop)/actions";
import { CODE_KEY, CODE_PARAM, normalizeCode } from "@/lib/discount";

const SEEN_KEY = "ag-offer-seen";
const DELAY_MS = 5000;
/** Someone who closes the bar isn't asked again for this long. */
const QUIET_MS = 30 * 86_400_000;
/** Pages where people are paying, checking an order or managing emails. */
const QUIET_PAGES = /^\/(cart|orders|account|unsubscribe)(\/|$)/;

const remember = () => {
  try {
    localStorage.setItem(SEEN_KEY, String(Date.now()));
  } catch {}
};

/** Slides up after 5 seconds and trades an email address for a first-order code (see server/discounts.ts). */
export function OfferBar({ percent, show }: { percent: number; show: boolean }) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const [saved, setSaved] = useState(false);
  const [state, action, pending] = useActionState(claimOfferAction, null);

  useEffect(() => {
    // Arriving from the email: keep the code for the cart and say so.
    const url = new URL(window.location.href);
    const code = url.searchParams.get(CODE_PARAM);
    if (code) {
      try {
        localStorage.setItem(CODE_KEY, normalizeCode(code));
      } catch {}
      remember();
      url.searchParams.delete(CODE_PARAM);
      window.history.replaceState(window.history.state, "", url);
      // eslint-disable-next-line react-hooks/set-state-in-effect -- the address bar can only be read in the browser
      setSaved(true);
      setOpen(true);
      return;
    }
    if (!show) return;
    try {
      if (localStorage.getItem(CODE_KEY) || Date.now() - Number(localStorage.getItem(SEEN_KEY) ?? 0) < QUIET_MS) return;
    } catch {}
    const t = setTimeout(() => setOpen(true), DELAY_MS);
    return () => clearTimeout(t);
  }, [show]);

  const code = state?.ok && !state.emailed ? state.code : null;
  useEffect(() => {
    if (!state?.ok) return;
    remember();
    if (code) {
      try {
        localStorage.setItem(CODE_KEY, code);
      } catch {}
    }
  }, [state, code]);

  if (!open || QUIET_PAGES.test(path)) return null;

  return (
    <section
      aria-label={`${percent}% off your first order`}
      className="offer-bar shop-pop fixed inset-x-3 bottom-20 z-40 p-5 md:inset-x-0 md:mx-auto md:bottom-4 md:w-[min(860px,calc(100vw-12rem))] md:px-7"
    >
      <button
        type="button"
        aria-label="Close"
        className="absolute top-2 right-2 rounded-full p-2 text-mute hover:text-bark"
        onClick={() => {
          remember();
          setOpen(false);
        }}
      >
        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
          <path d="m6 6 12 12M18 6 6 18" />
        </svg>
      </button>
      <div className="flex flex-col gap-4 md:flex-row md:pr-6 md:items-center md:justify-between md:gap-8" aria-live="polite">
        {saved ? (
          <Message title="Your discount is ready" text="We've added your code to your cart. It comes off when you check out." />
        ) : state?.ok ? (
          code ? (
            <Message title={`Your code: ${code}`} text="We've added it to your cart. It comes off when you check out." />
          ) : (
            <Message title="Check your email" text="Your code is on its way. If you don't see it in a minute, look in your spam folder." />
          )
        ) : (
          <>
            <Message title={`${percent}% off your first order`} text="New here? Leave your email and we'll send you a code." />
            <form action={action} className="md:w-[22rem] md:shrink-0">
              <div className="flex gap-2">
                <input name="email" type="email" required autoComplete="email" placeholder="Email" aria-label="Email" className="shop-field min-w-0" />
                {/* Bots fill every field; people never see this one. */}
                <input name="company" tabIndex={-1} autoComplete="off" className="hidden" aria-hidden="true" />
                <button disabled={pending} className="btn-shop shrink-0 px-5 py-2.5 whitespace-nowrap">
                  {pending ? "Sending…" : "Send my code"}
                </button>
              </div>
              {state && !state.ok && <p className="mt-2 text-sm text-red-700">{state.error}</p>}
              <p className="mt-2 text-xs text-mute">You&apos;ll also get new drops and offers by email. Unsubscribe any time.</p>
            </form>
          </>
        )}
      </div>
    </section>
  );
}

function Message({ title, text }: { title: string; text: string }) {
  return (
    <div className="pr-8 md:pr-0">
      <h2 className="shop-heading text-2xl text-bark">{title}</h2>
      <p className="mt-1 text-sm text-mute">{text}</p>
    </div>
  );
}
