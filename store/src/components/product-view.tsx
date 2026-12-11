"use client";

import { useState } from "react";
import { AddToCart, type PickerVariant } from "./add-to-cart";

export function ProductView(props: {
  handle: string;
  title: string;
  brandName: string;
  images: string[];
  optionNames: string[];
  variants: PickerVariant[];
  currency: string;
  perks: string[];
  children?: React.ReactNode;
}) {
  const [image, setImage] = useState(props.images[0] ?? props.variants[0]?.imageUrl ?? null);
  return (
    <div className="grid items-start gap-8 md:grid-cols-[1.45fr_1fr] lg:gap-6">
      <div className="md:sticky md:top-40">
        <div className="aspect-square overflow-hidden rounded-xl border border-white/20 bg-gradient-to-b from-[#e6ecff] to-[#a9dcff] shadow-[0_0_40px_rgb(70_120_255/0.18)]">
          {/* eslint-disable-next-line @next/next/no-img-element -- CDN images */}
          {image && <img src={image} alt={props.title} className="h-full w-full object-cover" />}
        </div>
        {props.images.length > 1 && (
          <div className="no-scrollbar mt-3 flex gap-2 overflow-x-auto">
            {props.images.slice(0, 12).map((src) => (
              <button
                key={src}
                type="button"
                onClick={() => setImage(src)}
                aria-label="Show this photo"
                className={`aspect-square w-20 shrink-0 overflow-hidden rounded-lg bg-gradient-to-b from-[#e6ecff] to-[#a9dcff] ring-2 ${src === image ? "ring-neon-sky" : "ring-transparent"}`}
              >
                {/* eslint-disable-next-line @next/next/no-img-element -- CDN images */}
                <img src={src} alt="" loading="lazy" className="h-full w-full object-cover" />
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="panel-neon p-6">
        <p className="text-sm font-medium tracking-wider text-neon-sky uppercase">{props.brandName}</p>
        <h1 className="mt-1 font-display text-2xl leading-tight font-bold text-white md:text-3xl">{props.title}</h1>
        <div className="mt-4">
          <AddToCart
            handle={props.handle}
            title={props.title}
            optionNames={props.optionNames}
            variants={props.variants}
            fallbackImage={props.images[0] ?? null}
            currency={props.currency}
            onImage={setImage}
          />
        </div>
        <ul className="mt-6 space-y-2.5 border-t border-white/10 pt-5 text-sm text-white/80">
          {props.perks.map((p) => (
            <li key={p} className="flex gap-2.5">
              <span className="text-neon-sky" aria-hidden="true">
                ✦
              </span>
              {p}
            </li>
          ))}
        </ul>
        {props.children}
      </div>
    </div>
  );
}
