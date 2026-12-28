"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { buttonClass, secondaryButtonClass } from "../_ui/kit";
import { inputClass } from "../input-class";

/** Writes the WhatsApp Channel post for a code. WhatsApp has no way to post to a Channel from here, so it's copied and pasted. */
export function ShareOffer({ message, channel }: { message: string; channel: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const text = useRef<HTMLTextAreaElement>(null);
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(text.current!.value);
      setCopied(true);
    } catch {
      // The browser refused: select it so it can be copied by hand.
      text.current!.select();
    }
  }

  return (
    <>
      <button type="button" className="underline" onClick={() => dialog.current?.showModal()}>
        Share on WhatsApp
      </button>
      <dialog ref={dialog} onClose={() => setCopied(false)} aria-label="Share on WhatsApp" className="m-auto w-[min(28rem,calc(100vw-2rem))] rounded-2xl p-5 text-left text-sm whitespace-normal text-ink backdrop:bg-black/40">
        <h2 className="text-base font-semibold">Share on WhatsApp</h2>
        <p className="mt-1 text-neutral-600">Change the words if you like, copy them, then paste them in your channel.</p>
        <textarea ref={text} defaultValue={message} onChange={() => setCopied(false)} rows={9} aria-label="Message" className={`${inputClass} mt-3`} />
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button type="button" onClick={copy} className={buttonClass}>
            {copied ? "Copied" : "Copy message"}
          </button>
          {channel && (
            <a href={channel} target="_blank" rel="noreferrer" className={secondaryButtonClass}>
              Open channel
            </a>
          )}
          <button type="button" onClick={() => dialog.current?.close()} className="ml-auto px-2 py-2 underline">
            Close
          </button>
        </div>
        {!channel && (
          <p className="mt-3 text-xs text-neutral-500">
            Add your channel&apos;s link in{" "}
            <Link href="/admin/theme" className="underline">
              Theme
            </Link>{" "}
            to open it from here and show it to customers.
          </p>
        )}
      </dialog>
    </>
  );
}
