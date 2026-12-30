"use client";
import { useEffect, useState } from "react";
import { cutout, type Cutout } from "./cutout";
import { Hanger, neckFor, PLAIN_LIFT, railVars } from "./hanger";

/** A garment picked in /admin/theme: its white background is removed in the browser, then it fades in on its hanger. */
export function RailGarment({ photo }: { photo: string }) {
  const [cut, setCut] = useState<Cutout | false>();
  useEffect(() => {
    let alive = true;
    // 800px is plenty for a garment this size, and quick to cut out.
    cutout(photo, 800).then((c) => alive && setCut(c));
    return () => {
      alive = false;
    };
  }, [photo]);
  if (cut === undefined) return null;

  const [left, top, width, height] = cut ? cut.box : [0, 0, 100, 100];
  const shown = Math.max(width, height * 0.78); // narrow garments keep their proportions next to the others
  const neck = cut ? neckFor(cut.top, cut.span) : undefined;
  const rail = neck ? neck.top - neck.lift : (cut ? cut.top : 0) - PLAIN_LIFT;
  const hanger = <Hanger rail={rail} x={neck?.x ?? (cut ? cut.x : 50)} neck={neck} scale={shown / 76} />;
  return (
    <span className="rail-garment rail-photo" style={railVars([left + width / 2 - shown / 2, top, shown], rail)}>
      {!neck && hanger}
      {/* eslint-disable-next-line @next/next/no-img-element -- cut-out photo (data URL) */}
      <img src={cut ? cut.url : photo} alt="" draggable={false} />
      {neck && hanger}
    </span>
  );
}
