"use client";

import { useEffect, useRef, useState } from "react";
import type { ProductPhoto } from "@/lib/photos";

const label = (p: ProductPhoto) => [p.colour, p.view && `${p.view} view`].filter(Boolean).join(", ");

/**
 * The plain product photos, shown under the wardrobe. Swipe (or use the arrows) to go through them,
 * tap one to see it full screen. Picking a colour brings that colour's photo into view.
 */
export function ProductPhotos({ photos, active, title }: { photos: ProductPhoto[]; active: string; title: string }) {
  const strip = useRef<HTMLUListElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const shown = useRef(active);
  const [open, setOpen] = useState(0);
  const current = photos[open];

  useEffect(() => {
    if (shown.current === active) return;
    shown.current = active;
    const i = photos.findIndex((p) => p.colour === active);
    const el = strip.current;
    const card = el?.children[i] as HTMLElement | undefined;
    // Scroll only the strip: scrollIntoView would also move the page.
    if (el && card) el.scrollTo({ left: card.offsetLeft - el.offsetLeft, behavior: "smooth" });
  }, [active, photos]);

  const slide = (dir: number) => strip.current?.scrollBy({ left: dir * strip.current.clientWidth * 0.9, behavior: "smooth" });
  const step = (dir: number) => setOpen((i) => (i + dir + photos.length) % photos.length);

  return (
    <section aria-label="Product photos" className="mt-6">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="font-display text-lg font-bold text-white">
          Photos <span className="text-sm font-medium text-white/60">({photos.length})</span>
        </h2>
        {photos.length > 2 && (
          <div className="hidden gap-2 md:flex">
            <Arrow dir={-1} label="Earlier photos" onClick={() => slide(-1)} />
            <Arrow dir={1} label="More photos" onClick={() => slide(1)} />
          </div>
        )}
      </div>
      <ul ref={strip} className="no-scrollbar flex snap-x gap-3 overflow-x-auto">
        {photos.map((p, i) => (
          <li key={p.src} className="w-[62%] shrink-0 snap-start md:w-[calc(50%-6px)]">
            <button
              type="button"
              onClick={() => {
                setOpen(i);
                dialog.current?.showModal();
              }}
              aria-label={`Enlarge photo ${i + 1}${label(p) ? `: ${label(p)}` : ""}`}
              className={`block aspect-square w-full cursor-zoom-in overflow-hidden rounded-xl border-2 bg-white ${p.colour === active ? "border-neon-sky" : "border-white/20"}`}
            >
              {/* eslint-disable-next-line @next/next/no-img-element -- CDN images */}
              <img src={p.src} alt="" loading="lazy" className="h-full w-full object-contain" />
            </button>
            {label(p) && <p className="mt-1.5 text-sm text-white/70 first-letter:uppercase">{label(p)}</p>}
          </li>
        ))}
      </ul>

      <dialog
        ref={dialog}
        aria-label={`${title} photos`}
        onClick={(e) => e.target === e.currentTarget && e.currentTarget.close()}
        onKeyDown={(e) => {
          if (e.key === "ArrowRight") step(1);
          if (e.key === "ArrowLeft") step(-1);
        }}
        className="m-auto w-[min(94vw,86dvh)] max-w-none overflow-visible bg-transparent p-0 backdrop:bg-black/85"
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- CDN images */}
        <img src={current.src} alt={[title, label(current)].filter(Boolean).join(", ")} loading="lazy" className="aspect-square w-full rounded-xl bg-white object-contain" />
        <div className="mt-3 flex items-center justify-between gap-3 text-sm text-white">
          <span className="first-letter:uppercase" aria-live="polite">
            {label(current) || title} · {open + 1} of {photos.length}
          </span>
          <span className="flex gap-2">
            {photos.length > 1 && (
              <>
                <Arrow dir={-1} label="Previous photo" onClick={() => step(-1)} />
                <Arrow dir={1} label="Next photo" onClick={() => step(1)} />
              </>
            )}
            <button type="button" onClick={() => dialog.current?.close()} className="h-10 rounded-full border border-white/30 bg-black/40 px-4 font-semibold hover:border-neon-sky">
              Close
            </button>
          </span>
        </div>
      </dialog>
    </section>
  );
}

function Arrow({ dir, label, onClick }: { dir: 1 | -1; label: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} aria-label={label} className="grid h-10 w-10 place-items-center rounded-full border border-white/30 bg-black/40 text-white hover:border-neon-sky">
      <span aria-hidden="true">{dir < 0 ? "←" : "→"}</span>
    </button>
  );
}
