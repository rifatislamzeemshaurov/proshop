"use client";
import { CSSProperties, useEffect, useRef, useState } from "react";
import { Loader2, Search, Star, X } from "lucide-react";
import ProductLink from "@/components/ProductLink";
import { ApiProduct, fetchProducts, imageFor, OFFLINE } from "@/lib/api";
import { thumb } from "@/lib/image-loader";
import { usePresence } from "@/lib/motion";
import Paginate from "./Paginate";

export default function SearchOverlay({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  const [results, setResults] = useState<ApiProduct[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const shown = usePresence(open, 300);

  useEffect(() => {
    if (!open) return;
    input.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  useEffect(() => {
    if (!open) return;
    const ctrl = new AbortController();
    const t = setTimeout(async () => {
      setLoading(true);
      setError("");
      try {
        const data = await fetchProducts(q, page, ctrl.signal);
        setResults(data.products);
        setPages(data.pages);
      } catch {
        if (!ctrl.signal.aborted) setError(OFFLINE);
      }
      if (!ctrl.signal.aborted) setLoading(false);
    }, 250);
    return () => { clearTimeout(t); ctrl.abort(); };
  }, [q, page, open]);

  if (!shown) return null;
  return (
    <div data-open={open} onClick={onClose} className="fade-panel fixed inset-0 z-[90] bg-black/70 px-4 pt-28 backdrop-blur-md">
      <div role="dialog" aria-modal="true" aria-label="Search" onClick={(e) => e.stopPropagation()} className="drop-panel border-spin mx-auto max-w-2xl overflow-hidden rounded-3xl bg-[#0d0a18]">
        <div className="flex items-center gap-3 border-b border-white/10 px-5 py-4">
          <Search className="h-5 w-5 text-white/50" />
          <input ref={input} value={q} maxLength={100} aria-label="Search products" onChange={(e) => { setQ(e.target.value); setPage(1); }} placeholder="Search products…" className="flex-1 bg-transparent text-lg outline-none placeholder:text-white/30" />
          {loading && <Loader2 className="h-5 w-5 animate-spin text-pink-400" />}
          <button onClick={onClose} className="rounded-full p-1 hover:bg-white/10" aria-label="Close"><X className="h-5 w-5" /></button>
        </div>
        <div className="max-h-[55vh] overflow-y-auto p-3">
          {error && <p role="alert" className="p-6 text-center text-pink-400">{error}</p>}
          {!error && !loading && results?.length === 0 && <p className="p-6 text-center text-white/40">No products match “{q}”.</p>}
          {results?.map((p, i) => (
            <div key={p._id} className="enter-left" style={{ "--d": `${i * 0.04}s` } as CSSProperties}>
              <ProductLink id={String(p._id)} onClick={onClose} className="flex items-center gap-4 rounded-2xl p-3 transition hover:bg-white/5">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={thumb(imageFor(p.image))} alt="" width={56} height={56} className="h-14 w-14 rounded-xl bg-white object-cover" />
                <span className="flex-1">
                  <span className="block font-medium">{p.name}</span>
                  <span className="flex items-center gap-1 text-xs text-white/50">{p.brand} · {p.category} · <Star className="h-3 w-3 fill-amber-300 text-amber-300" />{Number(p.rating).toFixed(1)}</span>
                </span>
                <span className="font-display font-bold">${p.price}</span>
              </ProductLink>
            </div>
          ))}
        </div>
        {!error && pages > 1 && (
          <div className="border-t border-white/10 py-3">
            <Paginate page={page} pages={pages} onChange={setPage} size="sm" />
          </div>
        )}
        <div className="border-t border-white/10 px-5 py-2 text-xs text-white/30">Live results · Esc to close</div>
      </div>
    </div>
  );
}
