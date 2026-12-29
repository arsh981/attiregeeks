"use client";

import { useEffect, useRef, useState } from "react";
import { categoryId } from "@/lib/category-id";

/** A row of category buttons that stays at the top, with the category on screen marked. */
export function CategoryNav({
  names,
  sticky = "sticky",
  look = "pills",
}: {
  names: string[];
  /** "md:sticky" where phones already have a bar at the top. */ sticky?: "sticky" | "md:sticky";
  /** "tabs" is the quieter underlined row on the ordering page. */ look?: "pills" | "tabs";
}) {
  const [active, setActive] = useState(0);
  const nav = useRef<HTMLElement>(null);
  const tapped = useRef<number | null>(null);
  const count = names.length;

  useEffect(() => {
    const update = () => {
      let current = 0;
      for (let i = 0; i < count; i++) {
        const section = document.getElementById(categoryId(i));
        if (section && section.getBoundingClientRect().top <= parseFloat(getComputedStyle(section).scrollMarginTop) + 4) current = i;
      }
      // Short categories at the end can't scroll to the top, so there the tapped one wins.
      if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2) current = tapped.current ?? current;
      else tapped.current = null;
      setActive(current);
    };
    window.addEventListener("scroll", update, { passive: true });
    return () => window.removeEventListener("scroll", update);
  }, [count]);

  useEffect(() => {
    const row = nav.current;
    const button = row?.children[active] as HTMLElement | undefined;
    if (row && button) row.scrollTo({ left: button.offsetLeft - row.clientWidth / 2 + button.clientWidth / 2 });
  }, [active]);

  if (count < 2) return null;
  return (
    <nav
      ref={nav}
      aria-label="Menu categories"
      className={`${sticky} top-0 z-10 -mx-4 flex overflow-x-auto px-4 [scrollbar-width:none] md:[scrollbar-width:thin] ${
        look === "tabs" ? "mb-8 gap-7 border-b border-slate-200 bg-white" : "mb-6 gap-2 bg-slate-50/90 py-3 backdrop-blur"
      }`}
    >
      {names.map((name, i) => (
        <a
          key={i}
          href={`#${categoryId(i)}`}
          aria-current={active === i ? "true" : undefined}
          onClick={() => {
            tapped.current = i;
            setActive(i);
          }}
          className={
            look === "tabs"
              ? `shrink-0 border-b-2 py-4 text-sm ${active === i ? "border-brand-600 font-semibold text-slate-900" : "border-transparent text-slate-600 hover:text-slate-900"}`
              : `shrink-0 rounded-full px-4 py-1.5 text-sm font-medium shadow-sm ring-1 ${
            active === i ? "bg-brand-600 text-white ring-brand-600" : "bg-white text-slate-700 ring-slate-200 hover:text-brand-700 hover:ring-brand-300"
          }`
          }
        >
          {name}
        </a>
      ))}
    </nav>
  );
}
