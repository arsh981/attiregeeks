"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { letterSizes } from "@/lib/fit";
import { isColourOption, swatchFor } from "@/lib/storefront";
import { FitFinder } from "./fit-finder";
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
}) {
  const { add } = useCart();
  const picked = props.picked;
  const [quantity, setQuantity] = useState(1);
  const [added, setAdded] = useState(false);

  const variant = useMemo(
    () => props.variants.find((v) => v.options.every((o, i) => o === picked[i])) ?? null,
    [props.variants, picked],
  );
  const valuesFor = (i: number) => [...new Set(props.variants.map((v) => v.options[i]).filter(Boolean))];
  const possible = (i: number, value: string) =>
    props.variants.some((v) => v.available && v.options[i] === value && v.options.every((o, j) => j === i || j > i || o === picked[j]));

  const choose = (i: number, value: string) => {
    props.onChoose(i, value);
    setAdded(false);
  };

  return (
    <div className="space-y-5">
      <div>
        <div className="flex items-baseline gap-3 text-xl font-bold text-gold">
          {variant ? formatPrice(variant.priceCents, props.currency) : "Unavailable"}
          {variant?.compareAtCents && variant.compareAtCents > variant.priceCents ? (
            <span className="text-base font-normal text-white/40 line-through">{formatPrice(variant.compareAtCents, props.currency)}</span>
          ) : null}
        </div>
        <p className="mt-1 text-sm text-white/75">Shipping calculated at checkout.</p>
      </div>
      {props.optionNames.map((name, i) => {
        const values = valuesFor(i);
        const swatches = isColourOption(name) && values.some((v) => swatchFor(v));
        const sizes = /^size$/i.test(name) ? letterSizes(values) : null;
        return (
          <fieldset key={name} aria-label={name} className="min-w-0">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="font-display text-sm font-bold tracking-wider text-neon-sky uppercase">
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
                      className={`h-10 w-10 rounded-full border border-white/30 transition ${selected ? "ring-2 ring-neon-sky ring-offset-2 ring-offset-night-800" : "hover:scale-105"} ${dim}`}
                      style={{ background: swatchFor(value) ?? "repeating-linear-gradient(45deg,#777 0 2px,#999 2px 4px)" }}
                    />
                  );
                return (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => choose(i, value)}
                    className={`min-w-12 rounded-md border px-3.5 py-2 text-sm font-semibold transition ${
                      selected
                        ? "border-neon-sky bg-neon-sky/10 text-white shadow-[0_0_14px_rgb(79_184_255/0.55)]"
                        : "border-white/20 text-white/90 hover:border-white/50"
                    } ${dim ? "line-through opacity-40" : ""}`}
                  >
                    {value}
                  </button>
                );
              })}
            </div>
            {sizes && (
              <div className="mt-3">
                <FitFinder
                  title={props.title}
                  image={variant?.imageUrl ?? props.fallbackImage}
                  price={variant ? formatPrice(variant.priceCents, props.currency) : ""}
                  sizes={sizes}
                  onSelect={(size) => choose(i, size)}
                />
              </div>
            )}
          </fieldset>
        );
      })}
      <div>
        <div className="mb-2 font-display text-sm font-bold tracking-wider text-neon-sky uppercase">Quantity</div>
        <div className="inline-flex items-center rounded-md border border-white/25 text-white">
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
          setAdded(true);
        }}
        className="btn-neon w-full py-4"
      >
        {variant?.available ? (added ? "Added ✓ Add another?" : "Add to cart") : "Sold out"}
      </button>
      {added && (
        <Link href="/cart" className="btn-outline-neon w-full">
          Go to cart and check out
        </Link>
      )}
    </div>
  );
}
