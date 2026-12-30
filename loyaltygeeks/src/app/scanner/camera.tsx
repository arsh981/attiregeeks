"use client";

import jsQR from "jsqr";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { showProgress } from "@/components/progress-bar";
import { Icon } from "@/components/icons";
import { cx } from "@/components/ui";
import { scanPath, scanTarget } from "@/lib/scan";
import { readBarcode } from "./barcode";
import { OfflineScan } from "./ui";

type Status = "starting" | "scanning" | "found" | "denied" | "notcard";

/** Live camera that reads a loyalty card (QR code or barcode) or gift card and opens it. QR cards work offline too. */
export function Camera({
  currency,
  justDone,
}: {
  currency?: string;
  /** Codes (customer id, member number) of the card staff just finished with, which may still be in view. */
  justDone?: string[];
}) {
  const router = useRouter();
  const video = useRef<HTMLVideoElement>(null);
  const track = useRef<MediaStreamTrack | null>(null);
  const [status, setStatus] = useState<Status>("starting");
  const [torch, setTorch] = useState<boolean | null>(null);
  const [offlineCard, setOfflineCard] = useState<string | null>(null);
  const paused = useRef(false);
  /** The card just handled, so it isn't picked up again until it has been out of view for a few seconds. */
  const recent = useRef<{ codes: string[]; until: number } | null>(null);

  const doneCodes = justDone?.join();
  useEffect(() => {
    if (doneCodes) recent.current = { codes: doneCodes.split(","), until: Date.now() + 5000 };
  }, [doneCodes]);

  useEffect(() => {
    let stream: MediaStream | null = null;
    let frame = 0;
    let stopped = false;
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    const band = document.createElement("canvas");
    const bandCtx = band.getContext("2d", { willReadFrequently: true });
    let count = 0;

    const tick = () => {
      if (stopped) return;
      const v = video.current;
      if (!paused.current && v && ctx && v.readyState >= 2 && v.videoWidth) {
        // Scan a centred square at a modest size: plenty for a QR code and cheap on phones.
        const side = Math.min(v.videoWidth, v.videoHeight);
        const size = Math.min(side, 640);
        canvas.width = canvas.height = size;
        ctx.drawImage(v, (v.videoWidth - side) / 2, (v.videoHeight - side) / 2, side, side, 0, 0, size, size);
        const img = ctx.getImageData(0, 0, size, size);
        let text = jsQR(img.data, size, size, { inversionAttempts: "dontInvert" })?.data ?? null;
        // Barcode cards: every few frames, look across a wide band through the middle.
        if (!text && bandCtx && ++count % 3 === 0) {
          const w = Math.min(v.videoWidth, 960);
          const h = Math.round(w / 3);
          const sh = Math.min(v.videoHeight, Math.round(v.videoWidth / 3));
          band.width = w;
          band.height = h;
          bandCtx.drawImage(v, 0, (v.videoHeight - sh) / 2, v.videoWidth, sh, 0, 0, w, h);
          text = readBarcode(bandCtx.getImageData(0, 0, w, h).data, w, h);
        }
        if (text) {
          const target = scanTarget(text);
          const code = target?.kind === "customer" ? target.id : target?.code;
          const seen = !!code && !!recent.current?.codes.includes(code) && Date.now() < recent.current.until;
          if (seen) recent.current!.until = Date.now() + 3000;
          if (target && !seen) {
            navigator.vibrate?.(80);
            setStatus("found");
            if (target.kind === "customer" && !navigator.onLine) {
              paused.current = true;
              setOfflineCard(target.id);
            } else {
              stopped = true;
              showProgress();
              router.push(scanPath(target));
              return;
            }
          } else if (!target) setStatus("notcard");
        }
      }
      frame = requestAnimationFrame(tick);
    };

    navigator.mediaDevices
      ?.getUserMedia({ video: { facingMode: "environment", width: { ideal: 1280 } }, audio: false })
      .then((s) => {
        if (stopped) return s.getTracks().forEach((t) => t.stop());
        stream = s;
        track.current = s.getVideoTracks()[0] ?? null;
        const caps = track.current?.getCapabilities?.() as (MediaTrackCapabilities & { torch?: boolean }) | undefined;
        if (caps?.torch) setTorch(false);
        if (video.current) {
          video.current.srcObject = s;
          void video.current.play();
        }
        setStatus("scanning");
        frame = requestAnimationFrame(tick);
      })
      .catch(() => setStatus("denied"));

    return () => {
      stopped = true;
      cancelAnimationFrame(frame);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [router]);

  const toggleTorch = async () => {
    if (torch === null || !track.current) return;
    try {
      await track.current.applyConstraints({ advanced: [{ torch: !torch } as MediaTrackConstraintSet] });
      setTorch(!torch);
    } catch {
      setTorch(null);
    }
  };

  const corner = "absolute h-10 w-10 border-white";
  return (
    <>
      <div className="relative aspect-square w-full overflow-hidden rounded-[28px] bg-black shadow-2xl shadow-brand-950/50 ring-1 ring-white/10">
        <video ref={video} playsInline muted className="h-full w-full object-cover" />
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_center,transparent_42%,rgb(0_0_0/0.55)_75%)]" />
        <div className="pointer-events-none absolute inset-[14%]">
          <span className={cx(corner, "top-0 left-0 rounded-tl-3xl border-t-4 border-l-4")} />
          <span className={cx(corner, "top-0 right-0 rounded-tr-3xl border-t-4 border-r-4")} />
          <span className={cx(corner, "bottom-0 left-0 rounded-bl-3xl border-b-4 border-l-4")} />
          <span className={cx(corner, "right-0 bottom-0 rounded-br-3xl border-r-4 border-b-4")} />
          {status === "scanning" && (
            <span className="animate-scanline absolute inset-x-3 h-0.5 rounded-full bg-gradient-to-r from-transparent via-fuchsia-300 to-transparent shadow-[0_0_16px_2px_rgb(232_121_249/0.7)]" />
          )}
          {status === "found" && (
            <span className="animate-pop absolute inset-0 grid place-items-center">
              <span className="grid h-16 w-16 place-items-center rounded-full bg-emerald-500 text-white shadow-lg">
                <Icon name="check" className="h-8 w-8" />
              </span>
            </span>
          )}
        </div>
        {torch !== null && (
          <button
            type="button"
            onClick={() => void toggleTorch()}
            className={cx("absolute top-3 right-3 rounded-full p-2.5 backdrop-blur", torch ? "bg-amber-300 text-slate-900" : "bg-black/40 text-white")}
            aria-label={torch ? "Turn flashlight off" : "Turn flashlight on"}
          >
            <Icon name="zap" className="h-5 w-5" />
          </button>
        )}
        <p className="absolute inset-x-0 bottom-4 px-6 text-center text-sm font-medium text-white drop-shadow">
          {status === "starting" && "Starting camera…"}
          {status === "scanning" && "Point at a rewards card or gift card QR code"}
          {status === "found" && "Got it!"}
          {status === "notcard" && "That code isn't one of your cards"}
          {status === "denied" && "Camera blocked. Allow camera access, or look the customer up below."}
        </p>
      </div>
      {offlineCard && (
        <OfflineScan
          customerId={offlineCard}
          currency={currency}
          onDone={() => {
            recent.current = { codes: [offlineCard], until: Date.now() + 5000 };
            setOfflineCard(null);
            setStatus("scanning");
            paused.current = false;
          }}
        />
      )}
    </>
  );
}
