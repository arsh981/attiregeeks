"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";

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

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(KEY) ?? "[]");
      // eslint-disable-next-line react-hooks/set-state-in-effect -- read once from localStorage after hydration
      if (Array.isArray(saved)) setItems(saved);
    } catch {}
    setReady(true);
  }, []);

  useEffect(() => {
    if (ready) localStorage.setItem(KEY, JSON.stringify(items));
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
    <a href="/cart" className="relative inline-flex items-center gap-2 rounded-full bg-ink px-4 py-2 text-sm font-medium text-white hover:bg-black/80">
      Cart
      <span className="grid h-5 min-w-5 place-items-center rounded-full bg-white px-1 text-xs font-semibold text-ink">{count}</span>
    </a>
  );
}

/** Empties the cart once an order is paid (rendered on the order page). */
export function ClearCart() {
  const { clear, ready } = useCart();
  useEffect(() => {
    if (ready) clear();
  }, [ready, clear]);
  return null;
}
