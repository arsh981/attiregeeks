"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Sticky header like the live theme: see-through with a big logo at the top of the page,
 * then a dark frosted bar with a smaller logo once you scroll past it.
 */
export function SiteHeader({ children }: { children: React.ReactNode }) {
  const ref = useRef<HTMLElement>(null);
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const el = ref.current!;
    const start = el.offsetTop + el.offsetHeight;
    const onScroll = () => setScrolled(window.scrollY > start);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    // Its live height lets the homepage video slide up under the whole header (see globals.css).
    const ro = new ResizeObserver(() => el.style.setProperty("--hdr-h", `${el.offsetHeight}px`));
    ro.observe(el);
    return () => {
      window.removeEventListener("scroll", onScroll);
      ro.disconnect();
    };
  }, []);
  return (
    <header ref={ref} className={`site-header${scrolled ? " is-scrolled" : ""}`}>
      {children}
    </header>
  );
}
