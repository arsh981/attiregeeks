"use client";

import { useMemo, useState } from "react";
import { labelPhotos } from "@/lib/photos";
import type { SizeGuide } from "@/lib/size-guide";
import { isColourOption } from "@/lib/storefront";
import { AddToCart, firstPick, nextPick, type PickerVariant } from "./add-to-cart";
import { ProductPhotos } from "./product-photos";
import { Wardrobe, type WardrobeItem } from "./wardrobe";

export function ProductView(props: {
  handle: string;
  title: string;
  brandName: string;
  images: string[];
  optionNames: string[];
  variants: PickerVariant[];
  currency: string;
  sizeGuide: SizeGuide | null;
  /** Show the size guide in cm first. */
  metric: boolean;
  promises: React.ReactNode;
  wardrobe: WardrobeItem[];
  description: React.ReactNode;
  children?: React.ReactNode;
}) {
  const [picked, setPicked] = useState(() => firstPick(props.variants));
  const firstVariant = props.variants.find((v) => v.options.every((o, i) => o === picked[i]));
  const [image, setImage] = useState(firstVariant?.imageUrl ?? props.images[0] ?? null);
  const colourIndex = props.optionNames.findIndex(isColourOption);

  const choose = (i: number, value: string) => {
    const target = nextPick(props.variants, picked, i, value);
    if (target) {
      setPicked(target.options);
      if (target.imageUrl) setImage(target.imageUrl);
    } else {
      setPicked((p) => p.map((o, j) => (j === i ? value : o)));
    }
  };

  const useWardrobe = colourIndex >= 0 && props.wardrobe.length >= 2;
  const photos = useMemo(() => labelPhotos(props.images, props.wardrobe), [props.images, props.wardrobe]);

  return (
    // Description under the photos, with the side panel spanning both rows. On a phone it comes after the panel, so the buy button stays close.
    <div className="grid items-start gap-8 md:grid-rows-[auto_1fr] md:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] lg:grid-cols-[minmax(0,68fr)_minmax(0,32fr)] lg:gap-10">
      <div className="min-w-0">
        {useWardrobe ? (
          <>
            <Wardrobe items={props.wardrobe} active={picked[colourIndex]} onPick={(c) => choose(colourIndex, c)} title={props.title} />
            <ProductPhotos photos={photos} active={picked[colourIndex]} title={props.title} />
          </>
        ) : (
          <div className="aspect-square overflow-hidden rounded-[18px] bg-white">
            {/* eslint-disable-next-line @next/next/no-img-element -- CDN images */}
            {image && <img src={image} alt={props.title} className="h-full w-full object-contain p-[4%]" />}
          </div>
        )}
        {!useWardrobe && props.images.length > 1 && (
          <div className="no-scrollbar mt-3 flex gap-2 overflow-x-auto">
            {props.images.slice(0, 12).map((src) => (
              <button
                key={src}
                type="button"
                onClick={() => setImage(src)}
                aria-label="Show this photo"
                className={`aspect-square w-16 shrink-0 overflow-hidden rounded-lg bg-tile ring-2 md:w-20 ${src === image ? "ring-bark" : "ring-transparent"}`}
              >
                {/* eslint-disable-next-line @next/next/no-img-element -- CDN images */}
                <img src={src} alt="" loading="lazy" className="h-full w-full object-cover" />
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="buy-panel min-w-0 md:col-start-2 md:row-span-2 md:row-start-1">
        <p className="brand-name text-sm text-mute">{props.brandName}</p>
        <h1 className="shop-heading mt-1 text-3xl break-words">{props.title}</h1>
        <div className="mt-4">
          <AddToCart
            handle={props.handle}
            title={props.title}
            optionNames={props.optionNames}
            variants={props.variants}
            fallbackImage={image ?? props.images[0] ?? null}
            currency={props.currency}
            picked={picked}
            onChoose={choose}
            sizeGuide={props.sizeGuide}
            metric={props.metric}
          />
        </div>
        {props.promises}
        {props.children}
      </div>
      {props.description}
    </div>
  );
}
