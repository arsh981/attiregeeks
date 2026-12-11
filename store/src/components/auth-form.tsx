"use client";

import { useActionState } from "react";
import type { FormState } from "@/app/(shop)/account/actions";

/** A storefront form wired to a server action, with its error or success line. */
export function AuthForm({
  action,
  submit,
  children,
}: {
  action: (prev: FormState, form: FormData) => Promise<FormState>;
  submit: string;
  children: React.ReactNode;
}) {
  const [state, run, pending] = useActionState(action, null);
  if (state?.done) return <p className="rounded-lg border border-[var(--shop-line)] bg-white/5 p-4 text-white/85">{state.done}</p>;
  return (
    <form action={run} className="flex flex-col gap-3">
      {children}
      {state?.error && (
        <p role="alert" className="text-sm text-rose-300">
          {state.error}
        </p>
      )}
      <button className="btn-neon mt-1 w-full py-3" disabled={pending}>
        {pending ? "Please wait…" : submit}
      </button>
    </form>
  );
}

export function GoogleButton({ next }: { next?: string }) {
  return (
    <a
      href={`/api/auth/google${next ? `?next=${encodeURIComponent(next)}` : ""}`}
      className="flex w-full items-center justify-center gap-3 rounded-lg border border-white/25 bg-white py-3 font-semibold text-[#1f1f1f] hover:bg-white/90"
    >
      <svg viewBox="0 0 48 48" className="h-5 w-5" aria-hidden="true">
        <path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.6 5.4 2.6 13.2l7.9 6.2C12.4 13.7 17.7 9.5 24 9.5z" />
        <path fill="#4285F4" d="M46.1 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.4c-.5 2.9-2.2 5.3-4.6 6.9l7.4 5.8c4.3-4 6.9-9.9 6.9-17.2z" />
        <path fill="#FBBC05" d="M10.5 28.6c-.5-1.4-.8-3-.8-4.6s.3-3.2.8-4.6l-7.9-6.2C.9 16.6 0 20.2 0 24s.9 7.4 2.6 10.8l7.9-6.2z" />
        <path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.4-5.8c-2.1 1.4-4.8 2.3-8.5 2.3-6.3 0-11.6-4.2-13.5-10l-7.9 6.2C6.6 42.6 14.6 48 24 48z" />
      </svg>
      Continue with Google
    </a>
  );
}
