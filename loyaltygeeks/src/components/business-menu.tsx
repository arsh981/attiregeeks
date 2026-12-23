"use client";

import { useEffect, useRef } from "react";
import { switchBusiness } from "@/app/(auth)/actions";
import type { MyBusiness } from "@/server/team";
import { businessHint } from "./business-hint";
import { Icon } from "./icons";
import { PendingButton } from "./pending-button";
import { cx } from "./ui";

/** Dropdown to move between the businesses this login belongs to. Shows nothing when there's only one. */
export function BusinessMenu({ businesses, currentId, className }: { businesses: MyBusiness[]; currentId: string; className?: string }) {
  const menu = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !menu.current?.contains(e.target as Node)) menu.current?.removeAttribute("open");
    };
    document.addEventListener("click", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("click", close);
      document.removeEventListener("keydown", close);
    };
  }, []);
  // Stay open, with a spinner on the picked row, until the switch has happened.
  useEffect(() => menu.current?.removeAttribute("open"), [currentId]);
  const current = businesses.find((b) => b.id === currentId);
  if (businesses.length < 2) return null;
  return (
    <details ref={menu} className={cx("group relative", className)}>
      <summary
        aria-label={`Switch business. Now in ${current?.name ?? "another business"}`}
        className="flex cursor-pointer list-none items-center gap-2.5 rounded-xl bg-white px-3 py-2 text-left ring-1 ring-slate-200 hover:ring-brand-300 [&::-webkit-details-marker]:hidden"
      >
        <Initial name={current?.name ?? "?"} />
        <span className="min-w-0 flex-1 truncate text-sm font-semibold text-slate-900">{current?.name ?? "Pick a business"}</span>
        <Icon name="chevronRight" className="h-4 w-4 shrink-0 rotate-90 text-slate-400 transition group-open:-rotate-90" />
      </summary>
      <div className="absolute inset-x-0 z-30 mt-1.5 max-h-80 overflow-y-auto rounded-xl bg-white p-1.5 shadow-xl ring-1 ring-slate-900/10">
        <div className="px-2.5 pt-1 pb-1.5 text-[11px] font-semibold tracking-wider text-slate-400 uppercase">Your businesses</div>
        {businesses.map((b) => (
          <form key={b.id} action={switchBusiness}>
            <input type="hidden" name="orgId" value={b.id} />
            <Row b={b} current={b.id === currentId} />
          </form>
        ))}
      </div>
    </details>
  );
}

function Row({ b, current }: { b: MyBusiness; current: boolean }) {
  return (
    <PendingButton
      look="row"
      disabled={current}
      aria-current={current || undefined}
      className={cx("flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left", current ? "bg-brand-50" : "hover:bg-slate-50")}
    >
      <Initial name={b.name} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium text-slate-900">{b.name}</span>
        <span className="block truncate text-xs text-slate-500">{businessHint(b)}</span>
      </span>
      {current && <Icon name="check" className="h-4 w-4 shrink-0 text-brand-600" />}
    </PendingButton>
  );
}

function Initial({ name }: { name: string }) {
  return (
    <span className="bg-brand-gradient grid h-7 w-7 shrink-0 place-items-center rounded-lg text-xs font-bold text-white">{name.slice(0, 1).toUpperCase()}</span>
  );
}
