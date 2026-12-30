"use client";

import { useEffect } from "react";
import { BUSINESS_COOKIE } from "@/lib/business-cookie";

const picked = () => document.cookie.split("; ").find((c) => c.startsWith(`${BUSINESS_COOKIE}=`))?.slice(BUSINESS_COOKIE.length + 1) ?? "";

/**
 * Keeps an open page and the picked business in step. If another tab switches business, this
 * page still shows the old one, so saving a form here would change the wrong business: reload
 * instead, when the person comes back to the tab or presses a button on it. Render with key={orgId}.
 */
export function BusinessGuard({ orgId }: { orgId: string }) {
  useEffect(() => {
    const atLoad = picked();
    const switched = () => {
      const now = picked();
      return now !== atLoad && now !== "" && now !== orgId;
    };
    const check = () => {
      if (document.visibilityState === "visible" && switched()) location.reload();
    };
    const submit = (e: Event) => {
      if (!switched()) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      location.reload();
    };
    window.addEventListener("focus", check);
    document.addEventListener("visibilitychange", check);
    window.addEventListener("submit", submit, true);
    return () => {
      window.removeEventListener("focus", check);
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("submit", submit, true);
    };
  }, [orgId]);
  return null;
}
