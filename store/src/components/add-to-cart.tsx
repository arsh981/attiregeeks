"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { letterSizes } from "@/lib/fit";
import { pixelData, trackMeta } from "@/lib/meta-pixel";
import { isColourOption, swatchFor } from "@/lib/storefront";
import type { SizeGuide as Guide } from "@/lib/size-guide";
import { FitFinder } from "./fit-finder";
import { SizeGuide } from "./size-guide";
import { formatPrice } from "./product-card";
import { useCart } from "./cart";

export type PickerVariant = {
  id: string;
  title: string;
  options: string[];
  priceCents: number;
  compareAtCents: number | null;
  imageUrl: string | null;
  available: boolean;
};

/** The options of the first variant that's in stock. */
export function firstPick(variants: PickerVariant[]) {
  return (variants.find((v) => v.available) ?? variants[0])?.options ?? [];
}

/** Picks option i = value, keeping later choices if that variant exists, else jumping to one in stock. */
export function nextPick(variants: PickerVariant[], picked: string[], i: number, value: string) {
  const next = [...picked];
  next[i] = value;
  const exact = variants.find((v) => v.options.every((o, j) => o === next[j]) && v.available);
  const fallback = variants.find((v) => v.available && v.options.slice(0, i + 1).every((o, j) => o === next[j]));
  return exact ?? fallback ?? null;
}

/** Option buttons (colour swatches, sizes…), price, quantity and Add to cart. The page owns which options are picked. */
export function AddToCart(props: {
  handle: string;
  title: string;
  optionNames: string[];
  variants: PickerVariant[];
  fallbackImage: string | null;
  currency: string;
  picked: string[];
  onChoose: (i: number, value: string) => void;
  sizeGuide: Guide | null;
  metric: boolean;
}) {
  const { add } = useCart();
  const picked = props.picked;
  const [quantity, setQuantity] = useState(1);
  const [added, setAdded] = useState(false);

  const variant = useMemo(
    () => props.variants.find((v) => v.options.every((o, i) => o === picked[i])) ?? null,
    [props.variants, picked],
  );
  const valuesFor = (i: number) => {
    const values = [...new Set(props.variants.map((v) => v.options[i]).filter(Boolean))];
    // XS, S, M… rather than the order Printful lists them in (unless some sizes aren't letters).
    const sizes = /^size$/i.test(props.optionNames[i]) ? letterSizes(values) : null;
    return sizes?.length === values.length ? sizes : values;
  };
  const possible = (i: number, value: string) =>
    props.variants.some((v) => v.available && v.options[i] === value && v.options.every((o, j) => j === i || j > i || o === picked[j]));

  const choose = (i: number, value: string) => {
    props.onChoose(i, value);
    setAdded(false);
  };

  return (
    <div className="space-y-5">
      <div>
        <div className="flex items-baseline gap-3 price text-xl">
          {variant ? formatPrice(variant.priceCents, props.currency) : "Unavailable"}
          {variant?.compareAtCents && variant.compareAtCents > variant.priceCents ? (
            <span className="text-base font-normal text-mute line-through">{formatPrice(variant.compareAtCents, props.currency)}</span>
          ) : null}
        </div>
        <p className="mt-1 text-sm text-mute">Shipping calculated at checkout.</p>
      </div>
      {props.optionNames.map((name, i) => {
        const values = valuesFor(i);
        const swatches = isColourOption(name) && values.some((v) => swatchFor(v));
        const sizes = /^size$/i.test(name) ? letterSizes(values) : null;
        return (
          <fieldset key={name} aria-label={name} className="min-w-0">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="shop-label">
                {name}
                {isColourOption(name) ? `: ${picked[i]}` : ""}
              </div>
            </div>
            <div className={`flex flex-wrap ${swatches ? "gap-3.5" : "gap-2.5"}`}>
              {values.map((value) => {
                const selected = picked[i] === value;
                const dim = possible(i, value) ? "" : "opacity-35";
                if (swatches)
                  return (
                    <button
                      key={value}
                      type="button"
                      title={value}
                      aria-label={value}
                      aria-pressed={selected}
                      onClick={() => choose(i, value)}
                      className={`swatch h-10 w-10 rounded-full border border-line transition ${selected ? "ring-2 ring-bark ring-offset-2 ring-offset-paper" : "hover:scale-105"} ${dim}`}
                      style={{ background: swatchFor(value) ?? "repeating-linear-gradient(45deg,#777 0 2px,#999 2px 4px)" }}
                    />
                  );
                return (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => choose(i, value)}
                    className={`size-option min-w-12 rounded-full border px-3.5 py-2 text-sm transition ${
                      selected
                        ? "border-bark bg-bark text-paper"
                        : "border-line text-bark hover:border-bark"
                    } ${dim ? "line-through opacity-40" : ""}`}
                  >
                    {value}
                  </button>
                );
              })}
            </div>
            {/^size$/i.test(name) && (sizes || props.sizeGuide) && (
              <div className="mt-3 flex flex-wrap gap-x-6">
                {sizes && (
                  <FitFinder
                    title={props.title}
                    image={variant?.imageUrl ?? props.fallbackImage}
                    price={variant ? formatPrice(variant.priceCents, props.currency) : ""}
                    sizes={sizes}
                    onSelect={(size) => choose(i, size)}
                  />
                )}
                {props.sizeGuide && <SizeGuide guide={props.sizeGuide} title={props.title} sizes={values} selected={picked[i]} metric={props.metric} />}
              </div>
            )}
          </fieldset>
        );
      })}
      <div>
        <div className="shop-label mb-2">Quantity</div>
        <div className="quantity inline-flex items-center rounded-full border border-line text-bark">
          <button type="button" aria-label="One fewer" className="px-4 py-2.5" onClick={() => setQuantity((q) => Math.max(1, q - 1))}>
            −
          </button>
          <span className="w-8 text-center" aria-live="polite">
            {quantity}
          </span>
          <button type="button" aria-label="One more" className="px-4 py-2.5" onClick={() => setQuantity((q) => Math.min(20, q + 1))}>
            +
          </button>
        </div>
      </div>
      <button
        type="button"
        disabled={!variant?.available}
        onClick={() => {
          if (!variant) return;
          add(
            {
              variantId: variant.id,
              title: props.title,
              variantTitle: variant.title,
              priceCents: variant.priceCents,
              imageUrl: variant.imageUrl ?? props.fallbackImage,
              handle: props.handle,
            },
            quantity,
          );
          trackMeta("AddToCart", pixelData([{ handle: props.handle, quantity, priceCents: variant.priceCents }], props.currency, props.title));
          setAdded(true);
        }}
        className="btn-shop w-full py-4"
      >
        {variant?.available ? (added ? "Added ✓ Add another?" : "Add to cart") : "Sold out"}
      </button>
      {added && (
        <Link href="/cart" className="btn-shop-outline w-full">
          Go to cart and check out
        </Link>
      )}
    </div>
  );
}
