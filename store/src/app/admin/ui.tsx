"use client";

import { useActionState } from "react";
import type { ActionState } from "./actions";

/** A form wired to a server action that shows its success or error message. */
export function ActionForm(props: {
  action: (state: ActionState, form: FormData) => Promise<ActionState>;
  children?: React.ReactNode;
  className?: string;
  submit: string;
  pendingText?: string;
  encType?: "multipart/form-data";
}) {
  const [state, formAction, pending] = useActionState(props.action, null);
  return (
    <form action={formAction} className={props.className ?? "space-y-3"}>
      {props.children}
      <button disabled={pending} className="rounded-full bg-ink px-5 py-2.5 text-sm font-semibold text-white hover:bg-black/80 disabled:opacity-60">
        {pending ? (props.pendingText ?? "Working…") : props.submit}
      </button>
      {state?.ok && <p className="rounded-xl bg-green-50 p-3 text-sm text-green-800">{state.ok}</p>}
      {state?.error && <p className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{state.error}</p>}
    </form>
  );
}

export const inputClass = "w-full rounded-xl border border-black/15 bg-white px-3 py-2 text-sm";
