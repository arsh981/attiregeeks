"use client";

import { useEffect, useRef } from "react";

/**
 * The live theme's animated star sky (its "ag_starfield" section), ported as is:
 * twinkling stars with a soft neon glow and the odd shooting star, on a fixed canvas behind the page.
 */
const N = 110;
const S = 1.3;
const STAR = "#DDEEFF";
const C1 = "#4FC3FF";
const C2 = "#7A6BFF";
const NEON = 0.45;

type Star = { x: number; y: number; r: number; p: number; s: number; c: string };
type Shot = { x: number; y: number; v: number; l: number; c: string };

export function Starfield() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const cv = ref.current;
    const cx = cv?.getContext("2d");
    if (!cv || !cx) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let W = 0;
    let H = 0;
    let stars: Star[] = [];
    const shots: Shot[] = [];

    function size() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      W = window.innerWidth;
      H = window.innerHeight;
      cv!.width = W * dpr;
      cv!.height = H * dpr;
      cx!.setTransform(dpr, 0, 0, dpr, 0, 0);
      const n = Math.max(20, Math.min(Math.round((N * (W * H)) / (1440 * 900)), 400));
      stars = [];
      for (let i = 0; i < n; i++) {
        const r = Math.random();
        stars.push({
          x: Math.random() * W,
          y: Math.random() * H,
          r: (0.4 + Math.random() * 0.8) * S,
          p: Math.random() * 6.28,
          s: 0.4 + Math.random() * 1.2,
          c: r < 0.15 ? C1 : r < 0.27 ? C2 : STAR,
        });
      }
    }

    function draw(t: number) {
      const c = cx!;
      c.clearRect(0, 0, W, H);
      for (const st of stars) {
        c.globalAlpha = 0.35 + 0.65 * Math.abs(Math.sin(st.p + t * 0.0006 * st.s));
        c.fillStyle = st.c;
        c.shadowBlur = 8 * NEON * st.r;
        c.shadowColor = st.c === STAR ? C1 : st.c;
        c.beginPath();
        c.arc(st.x, st.y, st.r, 0, 6.283);
        c.fill();
      }
      // About one every 5 seconds (draws run ~22 times a second), up to 3 at once.
      if (Math.random() < 0.009 && shots.length < 3) {
        shots.push({ x: Math.random() * W * 0.8, y: Math.random() * H * 0.4, v: 6 + Math.random() * 4, l: 0, c: Math.random() < 0.5 ? C1 : C2 });
      }
      for (let j = shots.length - 1; j >= 0; j--) {
        const o = shots[j];
        const len = 90;
        o.l += 1;
        o.x += o.v;
        o.y += o.v * 0.45;
        const g = c.createLinearGradient(o.x, o.y, o.x - len, o.y - len * 0.45);
        g.addColorStop(0, o.c);
        g.addColorStop(1, "rgba(0,0,0,0)");
        c.globalAlpha = Math.max(0, 1 - o.l / 60);
        c.strokeStyle = g;
        c.lineWidth = 1.6;
        c.shadowBlur = 12 * Math.max(NEON, 0.3);
        c.shadowColor = o.c;
        c.beginPath();
        c.moveTo(o.x, o.y);
        c.lineTo(o.x - len, o.y - len * 0.45);
        c.stroke();
        if (o.l > 60) shots.splice(j, 1);
      }
      c.globalAlpha = 1;
      c.shadowBlur = 0;
    }

    let last = 0;
    let raf = 0;
    function loop(t: number) {
      if (!document.hidden && t - last > 45) {
        draw(t);
        last = t;
      }
      raf = requestAnimationFrame(loop);
    }
    const onResize = () => {
      size();
      draw(performance.now());
    };
    size();
    window.addEventListener("resize", onResize);
    if (reduce) draw(0);
    else raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", onResize);
    };
  }, []);

  return (
    <div className="ag-sky" aria-hidden="true">
      <canvas ref={ref} />
    </div>
  );
}
