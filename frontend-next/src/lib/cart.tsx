"use client";
import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { useCatalog } from "./catalog";
import { Product } from "./products";

type Line = { id: string; qty: number };
type Ctx = {
  lines: (Line & { product: Product })[];
  count: number;
  total: number;
  open: boolean;
  setOpen: (v: boolean) => void;
  add: (id: string, qty?: number) => void;
  setQty: (id: string, qty: number) => void;
  remove: (id: string) => void;
  clear: () => void;
  ready: boolean;
};

const CartCtx = createContext<Ctx | null>(null);

/** Whatever is in storage, keep only well-formed lines: a damaged bag must not break the page. */
function load(): Line[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem("cart") ?? "[]");
    if (!Array.isArray(saved)) return [];
    return saved
      .filter((l): l is Line => typeof l?.id === "string" && Number.isInteger(l.qty) && l.qty > 0)
      .map(({ id, qty }) => ({ id, qty: Math.min(qty, 999) }));
  } catch {
    return [];
  }
}

export function CartProvider({ children }: { children: ReactNode }) {
  const { find } = useCatalog();
  const [raw, setRaw] = useState<Line[]>([]);
  const [open, setOpen] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    /* eslint-disable react-hooks/set-state-in-effect -- storage exists only in the browser */
    setRaw(load());
    setReady(true);
    /* eslint-enable react-hooks/set-state-in-effect */
    const onStorage = (e: StorageEvent) => { if (e.key === "cart") setRaw(load()); };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  useEffect(() => {
    if (!ready) return; // don't overwrite the saved bag before it has loaded
    const text = JSON.stringify(raw);
    try { if (localStorage.getItem("cart") !== text) localStorage.setItem("cart", text); } catch {}
  }, [raw, ready]);

  // Never more than is in stock, so checkout has nothing to complain about.
  const fit = useCallback((id: string, qty: number) => Math.min(qty, find(id)?.countInStock || 1), [find]);

  const add = useCallback((id: string, qty = 1) => {
    setRaw((r) => {
      const e = r.find((l) => l.id === id);
      return e ? r.map((l) => (l.id === id ? { id, qty: fit(id, l.qty + qty) } : l)) : [...r, { id, qty: fit(id, qty) }];
    });
    setOpen(true);
  }, [fit]);
  const remove = useCallback((id: string) => setRaw((r) => r.filter((l) => l.id !== id)), []);
  const setQty = useCallback((id: string, qty: number) =>
    setRaw((r) => (qty <= 0 ? r.filter((l) => l.id !== id) : r.map((l) => (l.id === id ? { id, qty: fit(id, qty) } : l)))), [fit]);
  const clear = useCallback(() => setRaw([]), []);

  const value = useMemo(() => {
    const lines = raw.flatMap((l) => {
      const product = find(l.id);
      return product ? [{ ...l, product }] : [];
    });
    return {
      lines,
      count: lines.reduce((a, l) => a + l.qty, 0),
      total: lines.reduce((a, l) => a + l.qty * l.product.price, 0),
      open, setOpen, add, setQty, remove, clear, ready,
    };
  }, [raw, find, open, add, setQty, remove, clear, ready]);

  return <CartCtx.Provider value={value}>{children}</CartCtx.Provider>;
}

export const useCart = () => {
  const c = useContext(CartCtx);
  if (!c) throw new Error("useCart outside provider");
  return c;
};
