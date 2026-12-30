"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";

const START = "lg:navigating";

/** Show the bar for a navigation started in code (router.push); links and search forms do it themselves. */
export const showProgress = () => window.dispatchEvent(new Event(START));

/** Whether following `url` loads another page of this site, rather than jumping within the current one. */
export function leavesPage(url: URL, here: URL) {
  return url.origin === here.origin && (url.pathname !== here.pathname || url.search !== here.search);
}

/** Thin bar across the top from the moment a link is pressed until the next page is on screen. */
export function ProgressBar() {
  const at = `${usePathname()}?${useSearchParams()}`;
  // The page the bar was started from: once the address changes, that load is over.
  const [from, setFrom] = useState<string | null>(null);
  const active = from === at;

  useEffect(() => {
    const start = () => setFrom(at);
    const stop = () => setFrom(null);
    const onClick = (e: MouseEvent) => {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a");
      if (!a?.href || a.hasAttribute("download") || (a.target && a.target !== "_self")) return;
      if (leavesPage(new URL(a.href), new URL(window.location.href))) start();
    };
    const onSubmit = (e: SubmitEvent) => {
      const f = e.target as HTMLFormElement;
      if (f.method !== "get" || !f.hasAttribute("data-search")) return;
      const url = new URL(f.action);
      url.search = new URLSearchParams(new FormData(f) as unknown as Record<string, string>).toString();
      if (leavesPage(url, new URL(window.location.href))) start();
    };
    window.addEventListener(START, start);
    window.addEventListener("pageshow", stop);
    document.addEventListener("click", onClick, true);
    document.addEventListener("submit", onSubmit, true);
    return () => {
      window.removeEventListener(START, start);
      window.removeEventListener("pageshow", stop);
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("submit", onSubmit, true);
    };
  }, [at]);

  // Never leave it running if a page fails to load or a download opened instead.
  useEffect(() => {
    if (!active) return;
    const t = setTimeout(() => setFrom(null), 15_000);
    return () => {
      clearTimeout(t);
      setFrom(null); // so coming back to this page later doesn't show the bar again
    };
  }, [active]);

  if (!active) return null;
  return <div role="progressbar" aria-label="Loading" className="lg-progress" />;
}
