"use client";

import { useEffect, useRef, useState } from "react";

/** Full-width hero video: 16:9 on desktop, a 9:16 cut on phones. Muted, so browsers allow autoplay. */
export function HeroVideo({ desktop, mobile, poster, label }: { desktop: string; mobile: string; poster?: string; label: string }) {
  const ref = useRef<HTMLVideoElement>(null);
  const [src, setSrc] = useState<string | null>(null);

  useEffect(() => {
    const mq = window.matchMedia("(max-width: 749px)");
    const pick = () => setSrc(mq.matches ? mobile : desktop);
    pick();
    mq.addEventListener("change", pick);
    return () => mq.removeEventListener("change", pick);
  }, [desktop, mobile]);

  useEffect(() => {
    ref.current?.play().catch(() => {});
  }, [src]);

  return (
    <div className="relative aspect-[9/16] w-full overflow-hidden bg-[#05060c] md:aspect-video">
      {src && <video ref={ref} key={src} src={src} aria-label={label} poster={poster} muted playsInline autoPlay loop preload="auto" className="absolute inset-0 h-full w-full object-cover" />}
    </div>
  );
}
