"use client";

import { useState } from "react";

export type WardrobeItem = { colour: string; front: string; back: string | null };

/**
 * The "wardrobe" gallery from the Shopify theme: the chosen colour hangs in front
 * on a rail, the other colours hang to the right; tap one to try it on.
 */
export function Wardrobe({ items, active, onPick, title }: { items: WardrobeItem[]; active: string; onPick: (colour: string) => void; title: string }) {
  const [back, setBack] = useState(false);
  const [swing, setSwing] = useState(0);
  const current = items.find((i) => i.colour === active) ?? items[0];
  const others = items.filter((i) => i !== current);
  const showBack = back && !!current.back;

  return (
    <div className="wd-stage" aria-label="Wardrobe" role="region">
      <div className="wd-rod" />
      <div className="wd-shelf" />
      {/* The colours waiting on the right of the rail */}
      {others.map((item, i) => {
        const step = others.length > 1 ? Math.min(9, 30 / (others.length - 1)) : 0;
        return (
          <button
            key={item.colour}
            type="button"
            aria-label={`Show ${item.colour}`}
            onClick={() => {
              onPick(item.colour);
              setBack(false);
              setSwing((n) => n + 1);
            }}
            className="wd-g"
            style={{ left: `${62 + i * step}%`, width: "30%", zIndex: 50 - i }}
          >
            <Hanger />
            {/* eslint-disable-next-line @next/next/no-img-element -- CDN mockups */}
            <img src={item.front} alt={`${title} – ${item.colour}`} className="wd-img" loading="lazy" />
          </button>
        );
      })}
      {/* The colour being tried on */}
      <div key={`${current.colour}-${swing}`} className="wd-g wd-on wd-swing" style={{ left: "6%", width: "54%", zIndex: 100 }}>
        <Hanger />
        {/* eslint-disable-next-line @next/next/no-img-element -- CDN mockups */}
        <img src={showBack ? current.back! : current.front} alt={`${title} – ${current.colour}${showBack ? " (back)" : ""}`} className="wd-img" />
      </div>
      <div className="wd-hud">
        Wardrobe · <b>{current.colour}</b>
      </div>
      {others.length > 0 && <div className="wd-hint">Tap a colour to try it on ▸</div>}
      {current.back && (
        <button type="button" className="wd-flip" onClick={() => setBack((b) => !b)}>
          ↻ {showBack ? "Front view" : "Back view"}
        </button>
      )}
    </div>
  );
}

function Hanger() {
  return (
    <svg className="wd-hanger" viewBox="0 0 100 40" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden="true">
      <path d="M50 14c0-5 7-5 7-10S53 -2 50 1" />
      <path d="M50 14 8 36h84L50 14Z" />
    </svg>
  );
}
