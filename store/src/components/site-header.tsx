"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Links change the page without reloading it, so an open menu would stay open. Once a link in the
 * header is clicked, fade out the hover menu it's in and any opened phone menu.
 */
function closeMenus(e: React.MouseEvent<HTMLElement>) {
  const link = (e.target as Element).closest("a");
  if (!link) return;
  const menu = link.closest<HTMLElement>(".menu");
  if (menu) {
    // The pointer is still over the menu, so keep it shut until reopenMenu.
    menu.dataset.closed = "";
    link.blur();
  }
  for (const d of e.currentTarget.querySelectorAll<HTMLDetailsElement>("details[open]")) {
    d.dataset.closing = "";
    setTimeout(() => {
      d.open = false;
      delete d.dataset.closing;
    }, 200);
  }
}

/** The pointer left the menu, or it was pressed or focused again: let it open as usual. */
function reopenMenu(e: React.SyntheticEvent<HTMLElement>) {
  const menu = (e.target as Element).closest<HTMLElement>(".menu");
  if (!menu) return;
  // Moving between items inside the menu isn't leaving it.
  if (e.type === "pointerout" && menu.contains((e.nativeEvent as PointerEvent).relatedTarget as Node | null)) return;
  delete menu.dataset.closed;
}

/**
 * Sticky header like the live theme: see-through with a big logo at the top of the page,
 * then a dark frosted bar with a smaller logo once you scroll past it.
 */
export function SiteHeader({ children }: { children: React.ReactNode }) {
  const ref = useRef<HTMLElement>(null);
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const el = ref.current!;
    // Two thresholds, not one: shrinking the header changes the page height, and Chrome's
    // scroll anchoring then moves scrollY back across a single threshold — which made the
    // header flip between big and small forever (flicker) when parked near that point.
    const start = el.offsetTop + el.offsetHeight; // shrink once scrolled past the full header
    const reset = 20; // only grow back when (almost) at the very top
    let ticking = false;
    const update = () => {
      ticking = false;
      const y = window.scrollY;
      setScrolled((prev) => (prev ? y > reset : y > start));
    };
    const onScroll = () => {
      if (!ticking) {
        ticking = true;
        requestAnimationFrame(update);
      }
    };
    update();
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
    <header ref={ref} onClick={closeMenus} onPointerOut={reopenMenu} onPointerDown={reopenMenu} onFocus={reopenMenu} className={`site-header${scrolled ? " is-scrolled" : ""}`}>
      {children}
    </header>
  );
}
