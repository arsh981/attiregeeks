"use client";

import { Hanger, neckFor, PLAIN_LIFT, type Neck } from "./hanger";
import { useEffect, useLayoutEffect, useRef, useState } from "react";

export type WardrobeItem = { colour: string; front: string; back: string | null };

// Same numbers as the Shopify theme's wardrobe script.
const SX = 0.3; // side garments are squeezed to 30% width…
const SY = 0.9; // …and 90% height, so they look like they hang edge-on
const DUR = 750;

/**
 * The "wardrobe" gallery from the Shopify theme: every colour hangs on a rail, the chosen one
 * faces you in the middle and the rest hang side-on to its left and right. Picking a colour
 * slides the rail and the garments sway. Photos get their white background cut out so they
 * hang like real clothes.
 */
export function Wardrobe({ items, active, onPick, title }: { items: WardrobeItem[]; active: string; onPick: (colour: string) => void; title: string }) {
  const stage = useRef<HTMLDivElement>(null);
  const els = useRef<(HTMLButtonElement | null)[]>([]);
  const prev = useRef<number | null>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [cut, setCut] = useState<Record<string, Cutout | false>>({});
  const [back, setBack] = useState(false);
  const [turning, setTurning] = useState(false);
  const [timedOut, setTimedOut] = useState(false);
  const sel = Math.max(0, items.findIndex((i) => i.colour === active));
  const current = items[sel];

  useEffect(() => {
    const el = stage.current!;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    let alive = true;
    const srcs = [...new Set(items.flatMap((i) => (i.back ? [i.front, i.back] : [i.front])))];
    for (const src of srcs) cutout(src).then((url) => alive && setCut((c) => ({ ...c, [src]: url })));
    const t = setTimeout(() => alive && setTimedOut(true), 5000);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [items]);

  // Position the garments (imperatively, like the theme, so the slide can start from the old spot).
  useLayoutEffect(() => {
    if (!size.w) return;
    const g = geom(size.w, size.h);
    stage.current!.querySelector<HTMLElement>(".wd-rod")!.style.top = `${g.rod - 3}px`;
    const from = prev.current;
    const animate = from !== null && from !== sel;
    els.current.forEach((el, i) => {
      if (!el) return;
      el.style.width = `${g.iw}px`;
      el.style.height = `${g.iw * 1.12}px`;
      el.style.top = `${g.rod}px`;
      el.style.zIndex = String(pos(i, sel, g).z);
      if (animate) {
        const a = pos(i, from, g);
        el.style.transition = "none";
        el.style.transform = `translateX(${a.x}px) ${a.t}`;
      }
    });
    if (animate) void stage.current!.offsetWidth;
    els.current.forEach((el, i) => {
      if (!el) return;
      const b = pos(i, sel, g);
      el.style.transition = animate ? `transform ${DUR}ms cubic-bezier(.3,.8,.3,1), opacity .4s` : "opacity .4s";
      el.style.transform = `translateX(${b.x}px) ${b.t}`;
      if (animate) {
        const a = pos(i, from, g);
        if (Math.abs(b.x - a.x) > 1) {
          const sw = el.querySelector<HTMLElement>(".wd-sw")!;
          sw.style.setProperty("--dir", b.x > a.x ? "1" : "-1");
          sw.style.animation = "none";
          void sw.offsetWidth;
          sw.style.animation = "wd-sway 1.25s ease-out";
        }
      }
    });
    prev.current = sel;
  }, [sel, size, items.length]);

  const loading = !size.w || (!timedOut && items.some((i) => cut[i.front] === undefined));
  const srcFor = (src: string) => (cut[src] ? cut[src].url : src);
  // All in photo coordinates (0 to 100). Each photo leaves a different gap above the garment, so its place
  // is worked out from where the garment itself starts.
  const place = (src: string, neck?: Neck) => {
    const rail = (cut[src] ? cut[src].top : 0) - (neck?.lift ?? PLAIN_LIFT);
    return { rail, top: size.w ? (-rail * geom(size.w, size.h).iw) / 100 : 0 };
  };
  const neckOf = (item: WardrobeItem) => {
    const c = cut[item.front];
    return c ? neckFor(c.top, c.span) : undefined;
  };
  const hasBack = !!current?.back;

  // Swipe the rail left/right to move through the colours (as well as tapping a garment).
  const swipe = useRef<{ x: number; moved: boolean } | null>(null);
  const go = (i: number) => {
    const item = items[Math.max(0, Math.min(items.length - 1, i))];
    if (item && item.colour !== current?.colour) {
      setBack(false);
      onPick(item.colour);
    }
  };

  const flip = () => {
    setTurning(true);
    setTimeout(() => setBack((b) => !b), 250);
    setTimeout(() => setTurning(false), 500);
  };

  return (
    <div
      ref={stage}
      onPointerDown={(e) => {
        swipe.current = { x: e.clientX, moved: false };
      }}
      onPointerUp={(e) => {
        const s = swipe.current;
        if (!s) return;
        const dx = e.clientX - s.x;
        if (Math.abs(dx) > 40) {
          s.moved = true;
          go(sel + (dx < 0 ? 1 : -1));
        }
      }}
      onKeyDown={(e) => {
        if (e.key === "ArrowRight") go(sel + 1);
        if (e.key === "ArrowLeft") go(sel - 1);
      }}
      style={{ touchAction: "pan-y" }}
      className={`wd-stage${loading ? " wd-loading" : ""}${back && hasBack ? " wd-back" : ""}${turning ? " wd-turning" : ""}`} role="group" aria-label="Wardrobe">
      <span className="wd-rod" />
      <span className="wd-shelf" />
      {items.map((item, i) => {
        const neck = neckOf(item);
        const front = place(item.front, neck);
        const rear = item.back ? place(item.back, neck) : front;
        const turned = back && i === sel && !!item.back;
        const behind = turned ? rear : front;
        const shape = cut[turned ? item.back! : item.front];
        const plainX = shape ? shape.x : 50;
        return (
        <button
          key={item.colour}
          ref={(el) => {
            els.current[i] = el;
          }}
          type="button"
          aria-pressed={i === sel}
          aria-label={i === sel ? `${title} in ${item.colour}` : `Try on ${item.colour}`}
          onClick={() => {
            if (swipe.current?.moved) {
              swipe.current = null;
              return;
            }
            if (i === sel) return;
            setBack(false);
            onPick(item.colour);
          }}
          className={`wd-g${i === sel ? " wd-on" : ""}${cut[item.front] === false ? " wd-raw" : ""}${item.back ? " wd-hasb" : ""}`}
        >
          <span className="wd-sw">
            {(!neck || turned) && (
              <span className="wd-hanger" style={{ top: behind.top }}>
                <Hanger rail={behind.rail} x={plainX} />
              </span>
            )}
            {/* eslint-disable-next-line @next/next/no-img-element -- cut-out mockups (data URLs) */}
            <img src={srcFor(item.front)} alt="" className="wd-img" style={{ top: front.top }} draggable={false} />
            {item.back && (
              // eslint-disable-next-line @next/next/no-img-element -- cut-out mockups (data URLs)
              <img src={srcFor(item.back)} alt="" className="wd-img wd-bk" style={{ top: rear.top }} draggable={false} />
            )}
            {neck && !turned && (
              <span className="wd-hanger wd-inside" style={{ top: front.top }}>
                <Hanger rail={front.rail} x={neck.x} neck={neck} />
              </span>
            )}
          </span>
        </button>
        );
      })}
      <span className="wd-hud">
        Wardrobe · <b>{current?.colour}</b>
      </span>
      {items.length > 1 && <span className="wd-hint">Tap a colour to try it on ▸</span>}
      {hasBack && (
        <button type="button" className="wd-turn" aria-pressed={back} onClick={flip}>
          ↻ {back ? "Front view" : "Back view"}
        </button>
      )}
    </div>
  );
}

type Geom = { cw: number; ch: number; iw: number; rod: number };

function geom(cw: number, ch: number): Geom {
  return { cw, ch, iw: Math.min(cw * 0.54, ch * 0.75), rod: ch * 0.085 };
}

function pos(i: number, s: number, g: Geom) {
  const c = g.cw / 2 - g.iw / 2;
  if (i === s) return { x: c, t: "scale(1)", z: 100 };
  const d = i - s;
  const sg = d > 0 ? 1 : -1;
  const k = Math.abs(d) - 1;
  const near = g.iw / 2 + g.iw * SX * 0.25 + 4;
  const step = g.iw * SX * 0.36;
  return { x: c + sg * (near + k * step), t: `scale(${SX},${SY})`, z: 50 - Math.abs(d) };
}

const cache = new Map<string, Promise<Cutout | false>>();

/** A photo without its background, and where the garment hangs from (0 to 100). span: its width a little below that. */
type Cutout = { url: string; x: number; top: number; span: number };

/** Finds where the garment hangs from. Photos showing front and back side by side hang from the higher one. */
function measure(bg: Uint8Array, w: number, h: number) {
  let first = 0;
  while (first < w * (h - 1) && bg[first]) first++;
  let left = w, right = 0;
  for (let i = Math.floor(first / w) * w, end = Math.min(w * h, i + Math.round(h * 0.02) * w); i < end; i++) {
    if (!bg[i]) {
      left = Math.min(left, i % w);
      right = Math.max(right, i % w);
    }
  }
  let x = (left + right) / 2 / w;
  if (!(Math.abs(x - 0.5) > 0.08)) x = 0.5;
  const col = Math.round(x * w);
  let y = 0;
  while (y < h - 1 && bg[y * w + col]) y++;
  const row = Math.min(h - 1, y + Math.round(h * 0.09)) * w;
  let a = 0, b = w - 1;
  while (a < b && bg[row + a]) a++;
  while (b > a && bg[row + b]) b--;
  return { x: x * 100, top: (y / h) * 100, span: ((b - a) / w) * 100 };
}

/** A smaller copy from the Shopify CDN, so cutting out is quick. */
function sized(src: string) {
  try {
    const u = new URL(src);
    if (u.hostname === "cdn.shopify.com" || u.pathname.includes("/cdn/shop/")) u.searchParams.set("width", "900");
    return u.toString();
  } catch {
    return src;
  }
}

/**
 * Cut the white studio background out of a mockup (flood fill from the edges, like the theme does)
 * and return it with where it hangs from, or false if the image can't be read.
 */
function cutout(src: string): Promise<Cutout | false> {
  if (cache.has(src)) return cache.get(src)!;
  const job = new Promise<Cutout | false>((resolve) => {
    const im = new Image();
    im.crossOrigin = "anonymous";
    im.onload = () => {
      try {
        const w = im.naturalWidth;
        const h = im.naturalHeight;
        const cv = document.createElement("canvas");
        cv.width = w;
        cv.height = h;
        const x = cv.getContext("2d", { willReadFrequently: true })!;
        x.drawImage(im, 0, 0);
        const d = x.getImageData(0, 0, w, h);
        const p = d.data;
        const n = w * h;
        const bg = new Uint8Array(n);
        const q = new Int32Array(n);
        let T = 0;
        const white = (i: number) => {
          const r = p[i * 4], g = p[i * 4 + 1], b = p[i * 4 + 2];
          if (p[i * 4 + 3] < 8) return true; // some photos are already cut out
          const mn = Math.min(r, g, b), mx = Math.max(r, g, b);
          return mn > T && mx - mn < 16;
        };
        const fill = (over: number) => {
          T = over;
          bg.fill(0);
          let qh = 0, qt = 0;
          const push = (i: number) => {
            if (!bg[i] && white(i)) {
              bg[i] = 1;
              q[qt++] = i; // qt ends as the number of pixels removed
            }
          };
          for (let i = 0; i < w; i++) {
            push(i);
            push(n - 1 - i);
          }
          for (let j = 0; j < h; j++) {
            push(j * w);
            push(j * w + w - 1);
          }
          while (qh < qt) {
            const k = q[qh++], cx = k % w;
            if (cx > 0) push(k - 1);
            if (cx < w - 1) push(k + 1);
            if (k >= w) push(k - w);
            if (k < n - w) push(k + w);
          }
          return qt;
        };
        // A white garment loses its fabric at the looser cutoff: then only remove pure white.
        const strict = fill(252);
        if (fill(232) > strict + n * 0.03) fill(252);
        for (let m = 0; m < n; m++) {
          if (bg[m]) {
            p[m * 4 + 3] = 0;
            continue;
          }
          const cx = m % w;
          const edge = (cx > 0 && bg[m - 1]) || (cx < w - 1 && bg[m + 1]) || (m >= w && bg[m - w]) || (m < n - w && bg[m + w]);
          if (edge) {
            const mn = Math.min(p[m * 4], p[m * 4 + 1], p[m * 4 + 2]);
            if (mn > 180) p[m * 4 + 3] = Math.round(255 * Math.min(1, (255 - mn) / 75));
          }
        }
        x.putImageData(d, 0, 0);
        resolve({ url: cv.toDataURL("image/png"), ...measure(bg, w, h) });
      } catch {
        resolve(false);
      }
    };
    im.onerror = () => resolve(false);
    im.src = sized(src);
  });
  cache.set(src, job);
  return job;
}
