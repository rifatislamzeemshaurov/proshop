"use client";
import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { fetchAllProducts, toProduct } from "./api";
import { Product, products as local } from "./products";

/** Live catalog from Django. Starts with the bundled products so pages render instantly. */
type Ctx = { items: Product[]; loaded: boolean; find: (id: string) => Product | undefined; refresh: () => Promise<void> };

const CatalogCtx = createContext<Ctx | null>(null);

export function CatalogProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Product[]>(local);
  const [loaded, setLoaded] = useState(false);

  const refresh = useCallback(
    () => fetchAllProducts()
      .then((all) => setItems(all.map(toProduct)), () => {}) // unreachable: keep what we have
      .then(() => setLoaded(true)),
    [],
  );
  useEffect(() => { void refresh(); }, [refresh]);

  const value = useMemo(() => {
    const byId = new Map(items.map((p) => [p.id, p]));
    return { items, loaded, refresh, find: (id: string) => byId.get(id) };
  }, [items, loaded, refresh]);
  return <CatalogCtx.Provider value={value}>{children}</CatalogCtx.Provider>;
}

export const useCatalog = () => {
  const c = useContext(CatalogCtx);
  if (!c) throw new Error("useCatalog outside provider");
  return c;
};
