"use client";

import { useState } from "react";
import { AddToCart, type PickerVariant } from "./add-to-cart";

export function ProductView(props: {
  handle: string;
  title: string;
  images: string[];
  optionNames: string[];
  variants: PickerVariant[];
  currency: string;
  children?: React.ReactNode;
}) {
  const [image, setImage] = useState(props.images[0] ?? props.variants[0]?.imageUrl ?? null);
  return (
    <div className="grid gap-10 md:grid-cols-2">
      <div>
        <div className="aspect-square overflow-hidden rounded-3xl bg-neutral-100">
          {/* eslint-disable-next-line @next/next/no-img-element -- CDN images */}
          {image && <img src={image} alt={props.title} className="h-full w-full object-cover" />}
        </div>
        {props.images.length > 1 && (
          <div className="mt-3 grid grid-cols-5 gap-2">
            {props.images.slice(0, 10).map((src) => (
              <button key={src} type="button" onClick={() => setImage(src)} className={`aspect-square overflow-hidden rounded-xl bg-neutral-100 ring-2 ${src === image ? "ring-ink" : "ring-transparent"}`}>
                {/* eslint-disable-next-line @next/next/no-img-element -- CDN images */}
                <img src={src} alt="" loading="lazy" className="h-full w-full object-cover" />
              </button>
            ))}
          </div>
        )}
      </div>
      <div>
        <h1 className="text-3xl font-black leading-tight">{props.title}</h1>
        <div className="mt-6">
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
        {props.children}
      </div>
    </div>
  );
}
