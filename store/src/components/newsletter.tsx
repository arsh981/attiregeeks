"use client";

import { useActionState } from "react";
import { subscribeAction } from "@/app/(shop)/actions";

/** "Subscribe to stay updated" box from the old footer. Sign-ups go to /admin/subscribers and Resend. */
export function Newsletter({ brandName }: { brandName: string }) {
  const [state, action, pending] = useActionState(subscribeAction, null);
  return (
    <div className="md:justify-self-end">
      <h2 className="font-display text-base font-bold text-white">Subscribe to stay updated - {brandName}</h2>
      {state?.ok ? (
        <p className="mt-4 text-sm text-neon-sky">Thanks, you&apos;re on the list.</p>
      ) : (
        <form action={action} className="mt-4 flex max-w-sm gap-2">
          <input name="email" type="email" required placeholder="Email" aria-label="Email" className="field-dark" />
          {/* Bots fill every field; people never see this one. */}
          <input name="company" tabIndex={-1} autoComplete="off" className="hidden" aria-hidden="true" />
          <button disabled={pending} className="btn-neon px-4 py-2" aria-label="Subscribe">
            →
          </button>
        </form>
      )}
      {state && !state.ok && <p className="mt-2 text-sm text-red-300">{state.error}</p>}
    </div>
  );
}
