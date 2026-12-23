"use client";

import type { ComponentProps } from "react";
import { useFormStatus } from "react-dom";

/**
 * A <button> that reacts the moment it is pressed: while its form's action runs it shows a
 * spinner and can't be pressed again, so slow connections don't look dead or send twice.
 * Outside a form it is a plain button. `look="row"` keeps the label readable (dimmed) behind
 * the spinner, for big list-row buttons. Styles are under "Button feedback" in globals.css.
 */
export function PendingButton({ look = "label", disabled, type, formAction, ...p }: ComponentProps<"button"> & { look?: "label" | "row" }) {
  const status = useFormStatus();
  const submits = type === undefined || type === "submit";
  // In a form with several actions, only the button that was pressed spins; the others just lock.
  const mine = submits && status.pending && (formAction === undefined || status.action === formAction);
  return (
    <button
      {...p}
      type={type}
      formAction={formAction}
      disabled={disabled || (submits && status.pending)}
      aria-busy={mine || undefined}
      data-pending={mine ? look : undefined}
    />
  );
}
