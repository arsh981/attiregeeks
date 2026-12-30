"use client";

import { useRef, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import { deleteProductsAction, type ActionState } from "../actions";

/** A Delete button that asks first. Deletes one product, or the ones ticked in the form `formId`. */
export function DeleteProducts(props: { product: { id: string; title: string } } | { formId: string }) {
  const [ids, setIds] = useState<string[] | null>(null); // products being confirmed; null = closed
  const [result, setResult] = useState<ActionState>(null);
  const [pending, start] = useTransition();
  const opener = useRef<HTMLButtonElement>(null);

  const open = () => {
    const chosen =
      "product" in props ? [props.product.id] : new FormData(document.getElementById(props.formId) as HTMLFormElement).getAll("ids").map(String);
    setResult(chosen.length ? null : { error: "Tick the products you want to delete first." });
    if (chosen.length) setIds(chosen);
  };
  const close = () => {
    setIds(null);
    opener.current?.focus();
  };
  const remove = () =>
    start(async () => {
      const r = await deleteProductsAction(ids!).catch(() => ({ error: "Something went wrong. Reload the page to see what was deleted." }));
      setResult(r);
      setIds(null);
    });

  const what = "product" in props ? `“${props.product.title}”` : `${ids?.length} product${ids?.length === 1 ? "" : "s"}`;
  return (
    <>
      <button ref={opener} type="button" onClick={open} className="rounded-full border border-red-200 px-3 py-1 text-xs font-semibold text-red-700 hover:bg-red-50">
        Delete
      </button>
      {result && (
        <span role="status" className={`max-w-xl text-xs ${result.error ? "text-red-700" : "text-green-800"}`}>
          {result.error ?? result.ok}
        </span>
      )}
      {ids &&
        createPortal(
          <dialog
            ref={(d) => {
              if (d && !d.open) d.showModal();
            }}
            onCancel={(e) => {
              e.preventDefault();
              if (!pending) close();
            }}
            aria-labelledby="delete-title"
            className="m-auto w-[min(26rem,calc(100vw-2rem))] rounded-2xl bg-white p-6 text-ink shadow-xl backdrop:bg-black/40"
          >
            <h2 id="delete-title" className="text-lg font-bold">
              Delete {what}?
            </h2>
            <p className="mt-2 text-sm text-neutral-600">
              This removes {ids.length === 1 ? "it" : "them"} from your shop and from Printful for good. Past orders stay as they are. To take {ids.length === 1 ? "it" : "them"} off the shop but keep{" "}
              {ids.length === 1 ? "it" : "them"}, use Hide instead.
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" autoFocus disabled={pending} onClick={close} className="rounded-full border border-black/15 px-4 py-2 text-sm font-semibold hover:bg-neutral-100 disabled:opacity-60">
                Cancel
              </button>
              <button type="button" disabled={pending} onClick={remove} className="rounded-full bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-60">
                {pending ? "Deleting…" : "Delete"}
              </button>
            </div>
          </dialog>,
          document.body,
        )}
    </>
  );
}
