"use client";

import { useEffect } from "react";
import { pixelData, trackMeta } from "@/lib/meta-pixel";

/** Tells the Meta pixel that a product page was opened. */
export function ViewContentEvent({ handle, title, priceCents, currency }: { handle: string; title: string; priceCents: number; currency: string }) {
  useEffect(() => trackMeta("ViewContent", pixelData([{ handle, quantity: 1, priceCents }], currency, title)), [handle, title, priceCents, currency]);
  return null;
}
