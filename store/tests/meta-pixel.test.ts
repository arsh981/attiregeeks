import { afterEach, expect, it, vi } from "vitest";
import { pixelData, trackMeta } from "@/lib/meta-pixel";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("adds up the cart and lists each product once", () => {
  const data = pixelData(
    [
      { handle: "tee", quantity: 2, priceCents: 2999 },
      { handle: "tee", quantity: 1, priceCents: 3199 },
      { handle: "hoodie", quantity: 1, priceCents: 5999 },
    ],
    "cad",
  );
  expect(data).toMatchObject({ content_ids: ["tee", "hoodie"], num_items: 4, value: 151.96, currency: "CAD" });
});

it("waits for the pixel, sends once, and can be stopped", () => {
  vi.useFakeTimers();
  const win: { fbq?: unknown } = {};
  vi.stubGlobal("window", win);
  const data = pixelData([{ handle: "tee", quantity: 1, priceCents: 2999 }], "cad", "Tee");
  trackMeta("ViewContent", data);
  trackMeta("AddToCart", data)();
  const fbq = vi.fn();
  win.fbq = fbq;
  vi.advanceTimersByTime(20_000);
  expect(fbq.mock.calls).toEqual([["track", "ViewContent", data]]);
});
