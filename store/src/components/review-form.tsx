"use client";

import { useActionState, useState } from "react";
import { reviewAction } from "@/app/(shop)/actions";

/** "Write a review" for one product on the customer's order page. */
export function ReviewForm({ token, handle, title, defaultName }: { token: string; handle: string; title: string; defaultName: string }) {
  const [state, action, pending] = useActionState(reviewAction, null);
  const [rating, setRating] = useState(0);
  const [hover, setHover] = useState(0);
  if (state?.ok) return <p className="text-sm text-neon-sky">Thanks for reviewing {title}! It&apos;ll appear on the store once we&apos;ve checked it.</p>;
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="token" value={token} />
      <input type="hidden" name="handle" value={handle} />
      <input type="hidden" name="rating" value={rating || ""} />
      <input name="company" tabIndex={-1} autoComplete="off" className="hidden" aria-hidden="true" />
      <div className="flex gap-1" role="radiogroup" aria-label="Your rating" onMouseLeave={() => setHover(0)}>
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={rating === n}
            aria-label={`${n} star${n === 1 ? "" : "s"}`}
            onClick={() => setRating(n)}
            onMouseEnter={() => setHover(n)}
            className={`text-2xl leading-none ${n <= (hover || rating) ? "text-yellow-300" : "text-white/25"}`}
          >
            ★
          </button>
        ))}
      </div>
      <input name="title" maxLength={120} placeholder="Title (optional)" aria-label="Review title" className="field-dark w-full" />
      <textarea name="body" required minLength={3} maxLength={4000} rows={3} placeholder="How's the fit, feel and print?" aria-label="Your review" className="field-dark w-full" />
      <input name="name" maxLength={60} defaultValue={defaultName} placeholder="Name shown with your review" aria-label="Your name" className="field-dark w-full" />
      <button disabled={pending} className="btn-neon px-5 py-2">
        {pending ? "Sending…" : "Post review"}
      </button>
      {state && !state.ok && <p className="text-sm text-red-300">{state.error}</p>}
    </form>
  );
}
