"use client";

import { useState } from "react";
import { inputClass } from "../input-class";

type Item = { handle: string; colour: string };
type Choice = { handle: string; title: string; colours: { colour: string; photo: string }[] };

const small = "grid size-9 place-items-center rounded-lg border border-black/15 text-sm hover:bg-neutral-50 disabled:opacity-30";

/** A list of clothes, for the homepage rail or a collection banner: product and colour per garment, in the order they hang. Sent with the form as JSON. */
export function RailPicker({ name, saved, original, choices, max = 16 }: { name: string; saved: Item[]; original: Item[]; choices: Choice[]; max?: number }) {
  const byHandle = new Map(choices.map((c) => [c.handle, c]));
  // Products no longer in the shop don't show on the rail, so they're dropped here too.
  const usable = (list: Item[]) => list.filter((i) => byHandle.has(i.handle)).map((i, n) => ({ ...i, key: n }));
  const [items, setItems] = useState(() => usable(saved));
  const [next, setNext] = useState(1000);

  const change = (at: number, item: Partial<Item>) => setItems(items.map((i, n) => (n === at ? { ...i, ...item } : i)));
  const move = (at: number, by: number) => {
    const list = [...items];
    list.splice(at + by, 0, ...list.splice(at, 1));
    setItems(list);
  };
  const add = () => {
    const free = choices.find((c) => !items.some((i) => i.handle === c.handle)) ?? choices[0];
    if (!free) return;
    setItems([...items, { handle: free.handle, colour: free.colours[0].colour, key: next }]);
    setNext(next + 1);
  };

  return (
    <div className="mt-3 space-y-2">
      <input type="hidden" name={name} value={JSON.stringify(items.map(({ handle, colour }) => ({ handle, colour })))} />
      <ol className="space-y-2">
        {items.map((item, n) => {
          const product = byHandle.get(item.handle)!;
          const colour = product.colours.find((c) => c.colour === item.colour) ?? product.colours[0];
          return (
            <li key={item.key} className="flex flex-wrap items-center gap-2 rounded-xl border border-black/10 p-2">
              <span className="w-5 text-center text-xs text-neutral-500">{n + 1}</span>
              {/* eslint-disable-next-line @next/next/no-img-element -- product photo */}
              <img src={colour.photo} alt="" className="size-12 rounded-lg object-cover" />
              <Select
                label={`Product ${n + 1}`}
                value={item.handle}
                options={choices.map((c) => [c.handle, c.title])}
                onChange={(handle) => change(n, { handle, colour: byHandle.get(handle)!.colours[0].colour })}
                className="min-w-40 flex-[2]"
              />
              {product.colours.length > 1 && (
                <Select label={`Colour ${n + 1}`} value={colour.colour} options={product.colours.map((c) => [c.colour, c.colour])} onChange={(c) => change(n, { colour: c })} className="min-w-32 flex-1" />
              )}
              <span className="ml-auto flex gap-1">
                <button type="button" className={small} disabled={n === 0} onClick={() => move(n, -1)} aria-label={`Move ${product.title} earlier`}>↑</button>
                <button type="button" className={small} disabled={n === items.length - 1} onClick={() => move(n, 1)} aria-label={`Move ${product.title} later`}>↓</button>
                <button type="button" className={small} onClick={() => setItems(items.filter((_, i) => i !== n))} aria-label={`Remove ${product.title}`}>✕</button>
              </span>
            </li>
          );
        })}
      </ol>
      <div className="flex flex-wrap items-center gap-4">
        <button type="button" onClick={add} disabled={items.length >= max || !choices.length} className="rounded-full border border-black/15 px-4 py-2 text-sm font-semibold hover:bg-neutral-50 disabled:opacity-40">
          Add a product
        </button>
        <button type="button" onClick={() => setItems(usable(original).map((i) => ({ ...i, key: i.key + next })))} className="text-xs text-neutral-600 underline">
          Use the original list
        </button>
        <span className="text-xs text-neutral-500">{items.length ? `${items.length} of up to ${max}` : "Empty: the original list shows."}</span>
      </div>
    </div>
  );
}

/** Uncontrolled, because saving resets the form: the key makes the picked option the one it resets to. */
function Select({ label, value, options, onChange, className }: { label: string; value: string; options: string[][]; onChange: (v: string) => void; className: string }) {
  return (
    <select key={value} aria-label={label} defaultValue={value} onChange={(e) => onChange(e.target.value)} className={`${inputClass} ${className}`}>
      {options.map(([v, text]) => (
        <option key={v} value={v}>
          {text}
        </option>
      ))}
    </select>
  );
}
