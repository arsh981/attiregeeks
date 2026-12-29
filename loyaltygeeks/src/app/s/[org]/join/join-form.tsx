"use client";

import { useActionState } from "react";
import { joinRewards, type JoinState } from "./actions";
import { inputCls } from "@/components/ui";

export function JoinForm({ orgSlug, referrer, store }: { orgSlug: string; referrer?: string; store?: string }) {
  const [state, action, pending] = useActionState<JoinState, FormData>(joinRewards, {});
  if (state.sent) {
    return (
      <div className="rounded-2xl bg-brand-50 p-5 text-sm text-brand-900">
        <p className="font-semibold">You&apos;re already a member.</p>
        <p className="mt-1">
          {state.sent === "sms"
            ? "We've texted you a link to your card."
            : state.sent === "email"
              ? "We've emailed you a link to your card."
              : "Ask us at the counter and we'll send you your card link."}
        </p>
      </div>
    );
  }
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="orgSlug" value={orgSlug} />
      {referrer && <input type="hidden" name="ref" value={referrer} />}
      {store && <input type="hidden" name="store" value={store} />}
      <label className="block text-sm font-medium">
        Name
        <input name="name" required maxLength={80} autoComplete="name" className={`${inputCls} mt-1`} />
      </label>
      <label className="block text-sm font-medium">
        Mobile number
        <input name="phone" type="tel" autoComplete="tel" className={`${inputCls} mt-1`} />
      </label>
      <label className="block text-sm font-medium">
        Email <span className="font-normal text-slate-400">(phone or email is enough)</span>
        <input name="email" type="email" autoComplete="email" className={`${inputCls} mt-1`} />
      </label>
      <label className="block text-sm font-medium">
        Birthday <span className="font-normal text-slate-400">(optional, for a birthday treat)</span>
        <input name="birthday" type="date" className={`${inputCls} mt-1`} />
      </label>
      <label className="flex items-start gap-2 text-sm text-slate-600">
        <input name="optIn" type="checkbox" className="mt-0.5 accent-brand-600" />
        Send me offers and rewards. You can opt out any time.
      </label>
      {state.error && <p className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{state.error}</p>}
      <button
        disabled={pending}
        className="w-full rounded-xl bg-brand-600 py-3 font-semibold text-white hover:bg-brand-700 disabled:opacity-60"
      >
        {pending ? "Joining…" : "Get my rewards card"}
      </button>
    </form>
  );
}
