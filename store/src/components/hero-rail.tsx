"use client";
import { useEffect, useRef, useState } from "react";

/** The homepage rail: a sideways scroller, with arrows that show only when there is more to see that way. */
export function HeroRail({ children }: { children: React.ReactNode }) {
  const list = useRef<HTMLUListElement>(null);
  const [more, setMore] = useState({ prev: false, next: false });

  useEffect(() => {
    const el = list.current!;
    const update = () => {
      const prev = el.scrollLeft > 4;
      const next = el.scrollLeft < el.scrollWidth - el.clientWidth - 4;
      setMore((m) => (m.prev === prev && m.next === next ? m : { prev, next }));
    };
    const ro = new ResizeObserver(update);
    ro.observe(el);
    el.addEventListener("scroll", update, { passive: true });
    return () => {
      ro.disconnect();
      el.removeEventListener("scroll", update);
    };
  }, []);

  const slide = (dir: number) => {
    const el = list.current!;
    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollBy({ left: dir * el.clientWidth * 0.7, behavior: calm ? "auto" : "smooth" });
  };

  return (
    <div className="hero-rail">
      <ul ref={list} aria-label="From the wardrobe">
        {children}
      </ul>
      {([["prev", -1, "Show previous clothes", "M15 5l-7 7 7 7"], ["next", 1, "Show more clothes", "M9 5l7 7-7 7"]] as const).map(([side, dir, label, d]) => (
        <button key={side} type="button" className={`hero-rail-${side}`} aria-label={label} disabled={!more[side]} onClick={() => slide(dir)}>
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
        </button>
      ))}
    </div>
  );
}
