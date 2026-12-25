"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { CODE_KEY } from "@/lib/discount";

/** A cart line as kept in the browser. Prices are re-checked on the server at checkout. */
export type CartItem = {
  variantId: string;
  quantity: number;
  title: string;
  variantTitle: string;
  priceCents: number;
  imageUrl: string | null;
  handle: string;
};

type Cart = {
  items: CartItem[];
  count: number;
  ready: boolean;
  add: (item: Omit<CartItem, "quantity">, quantity?: number) => void;
  setQuantity: (variantId: string, quantity: number) => void;
  clear: () => void;
};

const CartContext = createContext<Cart | null>(null);
const KEY = "ag-cart-v1";

export function CartProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<CartItem[]>([]);
  const [ready, setReady] = useState(false);
  const synced = useRef<string | null>(null);

  useEffect(() => {
    let local: CartItem[] = [];
    try {
      const saved = JSON.parse(localStorage.getItem(KEY) ?? "[]");
      if (Array.isArray(saved)) local = saved;
    } catch {}
    if (local.length) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- read once from localStorage after hydration
      setItems(local);
      setReady(true);
      return;
    }
    // Empty here: a signed-in shopper may have a cart saved from another device or from a reminder email.
    fetch("/api/cart")
      .then((r) => (r.ok ? (r.json() as Promise<{ items?: CartItem[] }>) : { items: [] }))
      .then((d) => {
        if (Array.isArray(d.items) && d.items.length) setItems(d.items);
      })
      .catch(() => {})
      .finally(() => setReady(true));
  }, []);

  useEffect(() => {
    if (!ready) return;
    const json = JSON.stringify(items);
    localStorage.setItem(KEY, json);
    if (synced.current === null) {
      synced.current = json; // the cart as loaded: nothing changed yet
      return;
    }
    if (synced.current === json) return;
    synced.current = json;
    // Signed-in shoppers: keep a copy on the server (ignored when signed out).
    const t = setTimeout(() => {
      fetch("/api/cart", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ items }), keepalive: true }).catch(() => {});
    }, 1500);
    return () => clearTimeout(t);
  }, [items, ready]);

  const add = useCallback((item: Omit<CartItem, "quantity">, quantity = 1) => {
    setItems((cur) => {
      const found = cur.find((i) => i.variantId === item.variantId);
      if (found) return cur.map((i) => (i === found ? { ...i, ...item, quantity: Math.min(20, i.quantity + quantity) } : i));
      return [...cur, { ...item, quantity }];
    });
  }, []);
  const setQuantity = useCallback((variantId: string, quantity: number) => {
    setItems((cur) =>
      quantity <= 0 ? cur.filter((i) => i.variantId !== variantId) : cur.map((i) => (i.variantId === variantId ? { ...i, quantity: Math.min(20, quantity) } : i)),
    );
  }, []);
  const clear = useCallback(() => setItems([]), []);

  const value = useMemo(
    () => ({ items, ready, count: items.reduce((s, i) => s + i.quantity, 0), add, setQuantity, clear }),
    [items, ready, add, setQuantity, clear],
  );
  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart() {
  const c = useContext(CartContext);
  if (!c) throw new Error("useCart outside CartProvider");
  return c;
}

export function CartLink() {
  const { count } = useCart();
  return (
    <a href="/cart" aria-label={`Cart, ${count} item${count === 1 ? "" : "s"}`} className="relative inline-flex p-2 text-bark hover:text-bark">
      <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
        <path d="M5 8h14l-1.2 11.2a1 1 0 0 1-1 .8H7.2a1 1 0 0 1-1-.8L5 8Z" />
        <path d="M9 8V6.5a3 3 0 0 1 6 0V8" />
      </svg>
      {count > 0 && (
        <span className="absolute -top-0.5 -right-0.5 grid h-5 min-w-5 place-items-center rounded-full bg-bark px-1 text-[11px] font-semibold text-paper">
          {count}
        </span>
      )}
    </a>
  );
}

/** Empties the cart once an order is paid (rendered on the order page). */
export function ClearCart() {
  const { clear, ready } = useCart();
  useEffect(() => {
    if (!ready) return;
    clear();
    try {
      localStorage.removeItem(CODE_KEY); // the discount code works once
    } catch {}
  }, [ready, clear]);
  return null;
}
