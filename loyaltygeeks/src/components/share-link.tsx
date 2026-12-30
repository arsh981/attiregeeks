"use client";

import { useState } from "react";

/** Shares a link with the phone's share sheet, or copies it where there isn't one. */
export function ShareLink({ url, text, className }: { url: string; text: string; className?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className={className}
      onClick={async () => {
        try {
          if (navigator.share) return await navigator.share({ text, url });
          await navigator.clipboard.writeText(url);
          setCopied(true);
          setTimeout(() => setCopied(false), 2000);
        } catch {
          // Closed the share sheet: nothing to do.
        }
      }}
    >
      {copied ? "Link copied" : "Share my link"}
    </button>
  );
}
