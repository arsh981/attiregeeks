import { useId } from "react";

/**
 * A wooden coat hanger, drawn in the coordinates of a square product photo (0 to 100 both ways).
 *
 * With a neck, it is drawn over the garment and clipped to the neck opening, so the wood shows inside the
 * collar or hood and disappears under the shoulders. Without one, it is only the hook, to go behind the garment.
 */
export type Neck = {
  /** How a photo of this garment is recognised: where it starts at the middle, and its width 9 lower. */
  top: number;
  span: number;
  /** The front edge of the neck opening, left to right from (left, start). Everything above it is open. */
  edge: string;
  left: number;
  start: number;
  /** The middle of the opening, and how high the hanger's bar sits. */
  x: number;
  wood: number;
  /** From the rail down to the garment. */
  lift: number;
};

/** Every blank the shop sells is photographed the same way each time, so each needs marking only once. */
export const NECKS = {
  staple: { top: 5.7, span: 62, edge: "C40.6 9 44 15.4 50 15.4S59 9 59.5 3.2", left: 40.3, start: 3.2, x: 50, wood: 9.6, lift: 9 },
  triblend: { top: 4.2, span: 62.5, edge: "C40 10 43.5 16 49.5 16S59 10 58.8 3.4", left: 39.8, start: 3.4, x: 49.5, wood: 8.6, lift: 9 },
  classic: { top: 6.8, span: 65.7, edge: "C41.6 10 44.5 15.8 50 15.8S58.4 10 58.8 4.6", left: 41.3, start: 4.6, x: 50, wood: 10.4, lift: 9 },
  garmentDyed: { top: 9, span: 57, edge: "C40.4 13 43 17.6 49 17.6S57.4 13 57.4 8.2", left: 40.4, start: 8.2, x: 49, wood: 12.6, lift: 9 },
  ringer: { top: 5.2, span: 64, edge: "C40.4 7.4 44.5 9.3 50 9.3S59.4 7.4 60.6 4.4", left: 39.4, start: 4.4, x: 50, wood: 7, lift: 9 },
  designTee: { top: 2.1, span: 51, edge: "C41 9 45 13.7 50 13.7S59 9 59.3 5", left: 40.8, start: 5, x: 50, wood: 7.4, lift: 9 },
  hoodUp: { top: 1.8, span: 21, edge: "C40.8 17 43.5 23 48.4 29.2L50 30 51.6 29C55 23.5 57.2 17 57.6 9", left: 41, start: 9, x: 49.6, wood: 22.6, lift: 6 },
  raglanUp: { top: 3.2, span: 23, edge: "C42.6 18 44.5 23.5 48.4 29H52.8C56 23.5 58 18 57.8 10", left: 43, start: 10, x: 50.4, wood: 23.4, lift: 6 },
  raglanDown: { top: 3.9, span: 31, edge: "C41 10.4 42.4 11.4 43.6 13.6L47.2 15.6 50.2 17.2 53 15.6 57.6 12.4C60 10.4 61.6 9 62.4 7", left: 38.2, start: 7.6, x: 50.2, wood: 10.4, lift: 9 },
  designHoodie: { top: 4.3, span: 33, edge: "C39 8 44 10.4 50 13.4 56 10.4 60.6 8 62.8 5.6", left: 36.2, start: 5.6, x: 50, wood: 8.4, lift: 9 },
  cropped: { top: 13.7, span: 25, edge: "C39 31 41 35.6 46 40.4L50.4 43 54 39.8C59 34.6 62 31 62.3 27", left: 39.6, start: 27, x: 50.6, wood: 34.6, lift: 6 },
  champion: { top: 3.4, span: 20, edge: "C38 23.4 40 25 46 27.4L50.6 29.4 54 27.4C59 25 63 23 65 21", left: 36, start: 21, x: 50.6, wood: 23.6, lift: 6 },
} satisfies Record<string, Neck>;

export const PLAIN_LIFT = 9;

/** The neck of a photo with these measurements, or undefined for models, side-by-side photos and new garments. */
export function neckFor(top: number, span: number): Neck | undefined {
  const off = (n: Neck) => Math.abs(n.top - top) * 2 + Math.abs(n.span - span);
  const best = Object.values(NECKS).reduce((a, b) => (off(b) < off(a) ? b : a));
  return off(best) < 3 ? best : undefined;
}

/** rail: the rail's height in the photo's coordinates (above the garment, so often negative). scale: size of hook and wood. */
export function Hanger({ rail, x = 50, neck, scale = 1, className }: { rail: number; x?: number; neck?: Neck; scale?: number; className?: string }) {
  const id = useId();
  const end = neck ? neck.wood - 1.7 * scale : rail + 15;
  const bend = rail + 9.5 * scale;
  const r = 4.7 * scale;
  const hook = `M${x} ${end}V${bend}c0 ${-3 * scale} ${r} ${-3.2 * scale} ${r} ${-6.7 * scale}a${r} ${r} 0 0 0 ${-2 * r} 0`;
  return (
    <svg className={className} viewBox="0 0 100 100" fill="none" strokeLinecap="round" aria-hidden="true">
      {neck && (
        <>
          <defs>
            <clipPath id={`${id}c`}>
              <path d={`M${neck.left} -60V${neck.start}${neck.edge}V-60Z`} />
            </clipPath>
            <linearGradient id={`${id}w`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#d9b184" />
              <stop offset="0.45" stopColor="#bd8d5c" />
              <stop offset="1" stopColor="#8a5f38" />
            </linearGradient>
          </defs>
          <g clipPath={`url(#${id}c)`}>
            <g className="hanger-wood" transform={`translate(${x} ${neck.wood}) scale(${scale})`}>
              <path d="M-26 8C-16 4.4-8 .4-3.6-1.2Q0-2.4 3.6-1.2C8 .4 16 4.4 26 8L25 11.6C15 7.4 7 3.2 0 2.6-7 3.2-15 7.4-25 11.6Z" fill={`url(#${id}w)`} />
              <path d="M-20 7C-12 3.6-6 .8 0 .3 6 .8 12 3.6 20 7M-15 6.2C-9 3.4-4 1.7 1 1.5" stroke="#7b5230" strokeOpacity="0.35" strokeWidth="0.22" />
              <path d="M-26 8C-16 4.4-8 .4-3.6-1.2Q0-2.4 3.6-1.2C8 .4 16 4.4 26 8" stroke="#f0d3ac" strokeOpacity="0.8" strokeWidth="0.3" />
            </g>
          </g>
        </>
      )}
      {/* Steel wire: dark edge, body, highlight. */}
      <path d={hook} stroke="#5f6266" strokeWidth={1.7 * scale} strokeLinecap={neck ? "butt" : "round"} />
      <path d={hook} stroke="#a9adb2" strokeWidth={1.05 * scale} />
      <path d={hook} stroke="#f4f5f6" strokeWidth={0.38 * scale} transform={`translate(${-0.22 * scale} ${-0.18 * scale})`} />
      {neck && <ellipse cx={x} cy={neck.wood - 1.7 * scale} rx={1.5 * scale} ry={0.55 * scale} fill="#8d8f93" stroke="#5f6266" strokeWidth="0.2" />}
    </svg>
  );
}
