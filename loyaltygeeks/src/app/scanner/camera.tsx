"use client";

import jsQR from "jsqr";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { customerIdFromQr } from "@/lib/scan";

/** Live camera that reads a loyalty card's QR code and opens that customer. */
export function Camera() {
  const router = useRouter();
  const video = useRef<HTMLVideoElement>(null);
  const [status, setStatus] = useState<"starting" | "scanning" | "found" | "denied" | "notcard">("starting");

  useEffect(() => {
    let stream: MediaStream | null = null;
    let frame = 0;
    let stopped = false;
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d", { willReadFrequently: true });

    const tick = () => {
      if (stopped) return;
      const v = video.current;
      if (v && ctx && v.readyState >= 2 && v.videoWidth) {
        // Scan a centred square at a modest size: plenty for a QR code and cheap on phones.
        const side = Math.min(v.videoWidth, v.videoHeight);
        const size = Math.min(side, 640);
        canvas.width = canvas.height = size;
        ctx.drawImage(v, (v.videoWidth - side) / 2, (v.videoHeight - side) / 2, side, side, 0, 0, size, size);
        const img = ctx.getImageData(0, 0, size, size);
        const code = jsQR(img.data, size, size, { inversionAttempts: "dontInvert" });
        if (code?.data) {
          const id = customerIdFromQr(code.data);
          if (id) {
            stopped = true;
            setStatus("found");
            navigator.vibrate?.(80);
            router.push(`/scanner/c/${id}`);
            return;
          }
          setStatus("notcard");
        }
      }
      frame = requestAnimationFrame(tick);
    };

    navigator.mediaDevices
      ?.getUserMedia({ video: { facingMode: "environment" }, audio: false })
      .then((s) => {
        if (stopped) return s.getTracks().forEach((t) => t.stop());
        stream = s;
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

  return (
    <div className="relative aspect-square w-full overflow-hidden rounded-3xl bg-black">
      <video ref={video} playsInline muted className="h-full w-full object-cover" />
      <div className="pointer-events-none absolute inset-10 rounded-3xl border-4 border-white/80" />
      <p className="absolute inset-x-0 bottom-3 text-center text-sm font-medium text-white drop-shadow">
        {status === "starting" && "Starting camera…"}
        {status === "scanning" && "Point at the customer's card QR code"}
        {status === "found" && "Card found!"}
        {status === "notcard" && "That QR code isn't a rewards card"}
        {status === "denied" && "Camera blocked. Allow camera access, or look the customer up below."}
      </p>
    </div>
  );
}
