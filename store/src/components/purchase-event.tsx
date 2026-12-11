"use client";

import { useEffect } from "react";

type W = Window & { gtag?: (...a: unknown[]) => void; fbq?: (...a: unknown[]) => void };

/** Tells Google Analytics, Google Ads and Meta about a paid order, once per order per browser. */
export function PurchaseEvent({ orderNumber, value, currency }: { orderNumber: number; value: number; currency: string }) {
  useEffect(() => {
    const key = `ag-purchase-${orderNumber}`;
    if (localStorage.getItem(key)) return;
    let tries = 0;
    const send = () => {
      const w = window as W;
      if ((!w.gtag && !w.fbq) && tries++ < 20) return void setTimeout(send, 500);
      w.gtag?.("event", "purchase", { transaction_id: String(orderNumber), value, currency });
      w.fbq?.("track", "Purchase", { value, currency });
      localStorage.setItem(key, "1");
    };
    send();
  }, [orderNumber, value, currency]);
  return null;
}
