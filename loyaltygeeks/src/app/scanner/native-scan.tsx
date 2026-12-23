"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { showProgress } from "@/components/progress-bar";
import { Icon } from "@/components/icons";
import { scanPath, scanTarget } from "@/lib/scan";
import { Camera } from "./camera";
import { buzz, nativeScan } from "./native";
import { OfflineScan, Spinner, type SaleProof } from "./ui";

/**
 * Scan button for the phone app: opens the phone's own full-screen scanner, then the card it
 * read. With no connection, cards open the offline form instead (same as the web camera).
 */
export function NativeScan({ currency, proof, autoStart }: { currency?: string; proof: SaleProof; autoStart: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [offlineCard, setOfflineCard] = useState<string | null>(null);
  /** The phone's scanner didn't open, so use the web camera instead. */
  const [fallback, setFallback] = useState(false);
  const started = useRef(false);

  const scan = useCallback(async () => {
    setBusy(true);
    setProblem(null);
    const r = await nativeScan();
    const target = "text" in r ? scanTarget(r.text) : null;
    if (target) {
      buzz("success");
      if (target.kind === "customer" && !navigator.onLine) setOfflineCard(target.id);
      else if (!navigator.onLine) setProblem("No connection. Barcodes and gift cards need one; QR code cards work offline.");
      else {
        showProgress();
        return router.push(scanPath(target));
      }
    } else if ("text" in r) {
      buzz("error");
      setProblem("That code isn't one of your cards. Try again, or look the customer up below.");
    } else if ("denied" in r) {
      setProblem("Camera access is off. Turn it on for LG Scanner in your phone's settings, or look the customer up below.");
    } else if ("failed" in r) {
      setFallback(true);
    }
    setBusy(false);
  }, [router]);

  // "Scan another card" opens the camera straight away, once: coming back here later shouldn't.
  useEffect(() => {
    if (!autoStart || started.current) return;
    started.current = true;
    window.history.replaceState(window.history.state, "", window.location.pathname);
    void scan();
  }, [autoStart, scan]);

  if (fallback) return <Camera currency={currency} proof={proof} />;
  return (
    <>
      <button
        type="button"
        onClick={() => void scan()}
        disabled={busy}
        className="bg-brand-gradient card-sheen grid aspect-square w-full place-items-center rounded-[28px] shadow-2xl shadow-fuchsia-950/40 ring-1 ring-white/20 transition active:scale-[0.98]"
      >
        <span className="flex flex-col items-center gap-5 px-8">
          <span className="grid h-28 w-28 place-items-center rounded-[32px] bg-white/15 ring-1 ring-white/25">
            {busy ? <Spinner className="h-10 w-10" /> : <Icon name="scan" className="h-14 w-14" />}
          </span>
          <span>
            <span className="block text-2xl font-bold">Scan a card</span>
            <span className="mt-1 block text-sm text-white/75">Rewards cards and gift cards</span>
          </span>
        </span>
      </button>
      {problem && (
        <p role="alert" className="rounded-2xl bg-amber-400/10 p-3.5 text-sm text-amber-100 ring-1 ring-amber-300/30">
          {problem}
        </p>
      )}
      {offlineCard && <OfflineScan customerId={offlineCard} currency={currency} proof={proof} onDone={() => setOfflineCard(null)} />}
    </>
  );
}
