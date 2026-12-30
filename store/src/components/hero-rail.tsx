"use client";
import { useEffect, useRef, useState } from "react";

const clamp = (n: number, max: number) => Math.max(-max, Math.min(max, n));

/**
 * Makes the clothes move like separate hangers on a real rail. When it is pushed, the hangers nearest the way it
 * moves go first and the others slide after them, bunching up at the ends, while every garment swings from its hook.
 * Returns a function that stops it.
 */
function hangFreely(list: HTMLUListElement) {
  let items: { el: HTMLElement; mid: number; slip: number; slipV: number; angle: number; angleV: number; v: number }[] = [];
  let width = 0;
  let last = list.scrollLeft;
  let time = 0;
  let frame = 0;

  const step = (now: number) => {
    const dt = time ? Math.min(0.032, (now - time) / 1000) || 0.001 : 0.016;
    time = now;
    const at = list.scrollLeft;
    const moved = at - last;
    last = at;
    let busy = Math.abs(moved) > 0.1;
    items.forEach((it, i) => {
      // How far from the leading side of the screen, 0 to 1: the further, the later it follows.
      const across = Math.max(0, Math.min(1, (it.mid - at) / list.clientWidth));
      const late = 0.08 + 0.5 * (moved > 0 ? across : 1 - across);
      const before = it.slip;
      it.slipV += (-90 * it.slip - 17 * it.slipV) * dt;
      it.slip += moved * late + it.slipV * dt;
      // No further than the hangers between it and the end of the rail can squeeze together.
      it.slip = Math.max(-i * 0.14 * width, Math.min((items.length - 1 - i) * 0.14 * width, it.slip));
      // The garment lags behind its hook, then swings back. Each has a slightly different weight.
      const v = it.v + (clamp((it.slip - before - moved) / dt, 2600) - it.v) * Math.min(1, dt * 14);
      const push = (v - it.v) * (i === items.length - 1 ? 0.018 : 0.036);
      it.v = v;
      const pace = 6 + (i % 3) * 0.45;
      it.angleV += push - (pace * pace * it.angle + 2.8 * it.angleV) * dt;
      it.angle += it.angleV * dt;
      if (Math.abs(it.angle) > 7) {
        it.angle = clamp(it.angle, 7);
        it.angleV = 0;
      }
      if (Math.abs(it.slip) + Math.abs(it.angle) * 5 + Math.abs(it.angleV) + Math.abs(it.v) * 0.1 > 0.5) busy = true;
      it.el.style.translate = `${it.slip.toFixed(2)}px`;
      it.el.style.rotate = `${it.angle.toFixed(3)}deg`;
    });
    if (busy) {
      frame = requestAnimationFrame(step);
      return;
    }
    frame = time = 0;
    for (const it of items) {
      it.slip = it.slipV = it.angle = it.angleV = it.v = 0;
      it.el.style.translate = it.el.style.rotate = "";
    }
  };
  const start = () => {
    if (!frame) frame = requestAnimationFrame(step);
  };
  const measure = () => {
    items = [...list.children].map((li, i) => {
      const { offsetLeft, offsetWidth } = li as HTMLElement;
      width = offsetWidth;
      return { ...(items[i] ?? { slip: 0, slipV: 0, angle: 0, angleV: 0, v: 0 }), el: li.firstElementChild as HTMLElement, mid: offsetLeft + offsetWidth / 2 };
    });
  };
  const ro = new ResizeObserver(measure);
  ro.observe(list);
  measure();
  list.addEventListener("scroll", start, { passive: true });
  return () => {
    ro.disconnect();
    cancelAnimationFrame(frame);
    list.removeEventListener("scroll", start);
    for (const it of items) it.el.style.translate = it.el.style.rotate = "";
  };
}

/** Lets a mouse grab the clothes and pull them along the rail (touch and trackpads already scroll it). */
function dragWithMouse(list: HTMLUListElement) {
  let from: { x: number; left: number } | null = null;
  let dragged = false;
  let speed = 0;
  let seen = { x: 0, t: 0 };
  let frame = 0;

  const down = (e: PointerEvent) => {
    cancelAnimationFrame(frame);
    dragged = false;
    if (e.pointerType !== "mouse" || e.button !== 0) return;
    from = { x: e.clientX, left: list.scrollLeft };
    seen = { x: e.clientX, t: e.timeStamp };
    speed = 0;
  };
  const move = (e: PointerEvent) => {
    if (!from) return;
    if (!dragged) {
      if (Math.abs(e.clientX - from.x) < 5) return;
      dragged = true;
      list.setPointerCapture(e.pointerId);
      list.dataset.dragging = "";
    }
    list.scrollLeft = from.left - (e.clientX - from.x);
    const dt = e.timeStamp - seen.t;
    if (dt > 0) speed = speed * 0.6 + ((seen.x - e.clientX) / dt) * 0.4;
    seen = { x: e.clientX, t: e.timeStamp };
  };
  const up = (e: PointerEvent) => {
    if (!from) return;
    from = null;
    delete list.dataset.dragging;
    if (!dragged || e.timeStamp - seen.t > 80 || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    // Let go while moving: glide to a stop.
    let left = list.scrollLeft;
    let time = performance.now();
    const glide = (now: number) => {
      const dt = Math.max(0, Math.min(32, now - time));
      time = now;
      left += speed * dt;
      speed *= Math.exp(-dt / 260);
      list.scrollLeft = left;
      if (Math.abs(speed) > 0.02) frame = requestAnimationFrame(glide);
    };
    frame = requestAnimationFrame(glide);
  };
  const stopGlide = () => cancelAnimationFrame(frame);
  // The end of a drag isn't a click on the product.
  const click = (e: MouseEvent) => {
    if (dragged) e.preventDefault();
    dragged = false;
  };
  list.addEventListener("pointerdown", down);
  list.addEventListener("pointermove", move);
  list.addEventListener("pointerup", up);
  list.addEventListener("pointercancel", up);
  list.addEventListener("wheel", stopGlide, { passive: true });
  list.addEventListener("click", click, true);
  return () => {
    stopGlide();
    list.removeEventListener("pointerdown", down);
    list.removeEventListener("pointermove", move);
    list.removeEventListener("pointerup", up);
    list.removeEventListener("pointercancel", up);
    list.removeEventListener("wheel", stopGlide);
    list.removeEventListener("click", click, true);
  };
}

const NUDGE = 46;

/** On a phone's first visit, slides the clothes a little and back to show that they move. Touching the rail stops it. */
function nudgeOnce(list: HTMLUListElement) {
  const timers: number[] = [];
  const stop = () => {
    timers.forEach(clearTimeout);
    list.style.scrollSnapType = "";
    list.removeEventListener("pointerdown", stop);
  };
  if (!matchMedia("(max-width: 749px) and (prefers-reduced-motion: no-preference)").matches) return stop;
  try {
    if (sessionStorage.getItem("rail-nudged")) return stop;
  } catch {
    return stop; // storage is blocked: better never than on every page view
  }
  const at = (ms: number, run: () => void) => timers.push(window.setTimeout(run, ms));
  at(1400, () => {
    // Already moved, scrolled out of view, or everything fits.
    if (list.scrollLeft > 4 || list.getBoundingClientRect().bottom < 120 || list.scrollWidth - list.clientWidth < NUDGE) return stop();
    sessionStorage.setItem("rail-nudged", "1");
    list.style.scrollSnapType = "none"; // snapping would pull it to the next garment
    list.scrollTo({ left: NUDGE, behavior: "smooth" });
  });
  at(2100, () => list.scrollTo({ left: 0, behavior: "smooth" }));
  at(2900, stop);
  list.addEventListener("pointerdown", stop);
  return stop;
}

/** The homepage rail: a sideways scroller, with arrows that show only when there is more to see that way. */
export function HeroRail({ children }: { children: React.ReactNode }) {
  const list = useRef<HTMLUListElement>(null);
  const [more, setMore] = useState({ prev: false, next: false, hint: false });

  useEffect(() => {
    const el = list.current!;
    const update = () => {
      const prev = el.scrollLeft > 4;
      const next = el.scrollLeft < el.scrollWidth - el.clientWidth - 4;
      const hint = next && el.scrollLeft < NUDGE + 10;
      setMore((m) => (m.prev === prev && m.next === next && m.hint === hint ? m : { prev, next, hint }));
    };
    const ro = new ResizeObserver(update);
    ro.observe(el);
    el.addEventListener("scroll", update, { passive: true });
    const stopDrag = dragWithMouse(el);
    const stopHang = matchMedia("(prefers-reduced-motion: reduce)").matches ? undefined : hangFreely(el);
    const stopNudge = nudgeOnce(el);
    return () => {
      stopNudge();
      stopDrag();
      stopHang?.();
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
    <div className="hero-rail home-rail">
      <ul ref={list} aria-label="From the wardrobe">
        {children}
      </ul>
      {/* Phones have no arrows, so this says it in words. Screen readers get the list itself. */}
      <p className="rail-hint" aria-hidden="true" data-off={more.hint ? undefined : ""}>
        Swipe to see more
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="M4 12h16M14 6l6 6-6 6" /></svg>
      </p>
      {([["prev", -1, "Show previous clothes", "M15 5l-7 7 7 7"], ["next", 1, "Show more clothes", "M9 5l7 7-7 7"]] as const).map(([side, dir, label, d]) => (
        <button key={side} type="button" className={`hero-rail-${side}`} aria-label={label} disabled={!more[side]} onClick={() => slide(dir)}>
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
        </button>
      ))}
    </div>
  );
}
