"use client";

import { useMemo, useState } from "react";
import { formatMoney } from "@/lib/money";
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

/** Option buttons (colour, size…), price, and Add to cart. */
export function AddToCart(props: {
  handle: string;
  title: string;
  optionNames: string[];
  variants: PickerVariant[];
  fallbackImage: string | null;
  currency: string;
  onImage?: (url: string) => void;
}) {
  const { add } = useCart();
  const first = props.variants.find((v) => v.available) ?? props.variants[0];
  const [picked, setPicked] = useState<string[]>(first?.options ?? []);
  const [added, setAdded] = useState(false);

  const variant = useMemo(
    () => props.variants.find((v) => v.options.every((o, i) => o === picked[i])) ?? null,
    [props.variants, picked],
  );
  const valuesFor = (i: number) => [...new Set(props.variants.map((v) => v.options[i]).filter(Boolean))];
  const possible = (i: number, value: string) =>
    props.variants.some((v) => v.available && v.options[i] === value && v.options.every((o, j) => j === i || j > i || o === picked[j]));

  return (
    <div className="space-y-5">
      <div className="flex items-baseline gap-3 text-2xl font-semibold">
        {variant ? formatMoney(variant.priceCents, props.currency) : "Unavailable"}
        {variant?.compareAtCents && variant.compareAtCents > variant.priceCents ? (
          <span className="text-base font-normal text-neutral-400 line-through">{formatMoney(variant.compareAtCents, props.currency)}</span>
        ) : null}
      </div>
      {props.optionNames.map((name, i) => (
        <fieldset key={name}>
          <legend className="mb-2 text-sm font-medium">
            {name}: <span className="text-neutral-500">{picked[i]}</span>
          </legend>
          <div className="flex flex-wrap gap-2">
            {valuesFor(i).map((value) => {
              const selected = picked[i] === value;
              return (
                <button
                  key={value}
                  type="button"
                  onClick={() => {
                    const next = [...picked];
                    next[i] = value;
                    // Keep later choices if they still exist, otherwise jump to an available one.
                    const exact = props.variants.find((v) => v.options.every((o, j) => o === next[j]) && v.available);
                    const fallback = props.variants.find((v) => v.available && v.options.slice(0, i + 1).every((o, j) => o === next[j]));
                    const target = exact ?? fallback;
                    setPicked(target ? target.options : next);
                    if (target?.imageUrl) props.onImage?.(target.imageUrl);
                    setAdded(false);
                  }}
                  className={`rounded-full border px-4 py-2 text-sm transition ${
                    selected ? "border-ink bg-ink text-white" : "border-black/15 hover:border-ink"
                  } ${possible(i, value) ? "" : "opacity-40 line-through"}`}
                >
                  {value}
                </button>
              );
            })}
          </div>
        </fieldset>
      ))}
      <button
        type="button"
        disabled={!variant?.available}
        onClick={() => {
          if (!variant) return;
          add({
            variantId: variant.id,
            title: props.title,
            variantTitle: variant.title,
            priceCents: variant.priceCents,
            imageUrl: variant.imageUrl ?? props.fallbackImage,
            handle: props.handle,
          });
          setAdded(true);
        }}
        className="w-full rounded-full bg-ink px-6 py-4 font-semibold text-white transition hover:bg-black/80 disabled:cursor-not-allowed disabled:bg-neutral-300"
      >
        {variant?.available ? (added ? "Added ✓ Add another?" : "Add to cart") : "Sold out"}
      </button>
      {added && (
        <a href="/cart" className="block text-center text-sm font-medium underline">
          Go to cart and check out
        </a>
      )}
    </div>
  );
}
