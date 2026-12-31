type W = Window & { fbq?: (...a: unknown[]) => void };

export type PixelItem = { handle: string; quantity: number; priceCents: number };

/** What Meta wants with a shopping event. A product is named by its handle, whatever colour or size. */
export function pixelData(items: PixelItem[], currency: string, title?: string) {
  return {
    content_type: "product",
    content_ids: [...new Set(items.map((i) => i.handle))],
    contents: items.map((i) => ({ id: i.handle, quantity: i.quantity, item_price: i.priceCents / 100 })),
    ...(title ? { content_name: title } : {}),
    num_items: items.reduce((s, i) => s + i.quantity, 0),
    value: items.reduce((s, i) => s + i.priceCents * i.quantity, 0) / 100,
    currency: currency.toUpperCase(),
  };
}

/**
 * Sends a shopping event to the Meta pixel (set up in components/analytics.tsx). The pixel loads after the
 * page, so this waits up to 10 seconds for it, then gives up (pixel off in /admin/theme, or blocked).
 * Returns a function that stops the waiting.
 */
export function trackMeta(event: "ViewContent" | "AddToCart" | "InitiateCheckout", data: ReturnType<typeof pixelData>) {
  let tries = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const send = () => {
    const { fbq } = window as W;
    if (fbq) fbq("track", event, data);
    else if (tries++ < 20) timer = setTimeout(send, 500);
  };
  send();
  return () => clearTimeout(timer);
}
