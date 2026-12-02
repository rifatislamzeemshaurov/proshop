"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowRight, Heart, Loader2, Minus, Plus, Trash2, X } from "lucide-react";
import Image from "@/components/ProductImage";
import ProductLink from "@/components/ProductLink";
import { useAuth } from "@/lib/auth";
import { useCart } from "@/lib/cart";
import { usePresence } from "@/lib/motion";
import { useSaved } from "@/lib/saved";

const SAVED_SHOWN = 3; // the rest are one click away, on the saved page

export default function CartDrawer() {
  const { open, setOpen, lines, total, add, setQty, remove } = useCart();
  const { user } = useAuth();
  const { items: saved, save, remove: unsave } = useSaved();
  const [leaving, setLeaving] = useState<string | null>(null);
  const [moving, setMoving] = useState<string | null>(null);
  const shown = usePresence(open, 300);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, setOpen]);

  if (!shown) return null;
  const close = () => setOpen(false);

  /** From the bag to the saved list. Visitors sign in first, and find it saved when they come back. */
  const later = async (id: string) => {
    if (!user) {
      close();
      void save(id);
      return;
    }
    setMoving(id);
    const ok = await save(id, true);
    setMoving(null);
    if (ok) setLeaving(id); // slides out of the bag, then is removed
  };
  /** From the saved list back to the bag. */
  const toBag = (id: string) => {
    add(id);
    void unsave(id, true);
  };

  return (
    <>
      <div data-open={open} onClick={close} className="fade-panel fixed inset-0 z-[70] bg-black/60 backdrop-blur-sm" />
      <aside data-open={open} role="dialog" aria-modal="true" aria-label="Your bag"
        className="slide-panel fixed right-0 top-0 z-[80] flex h-full w-full max-w-md flex-col border-l border-white/10 bg-[#0b0914]">
        <div className="flex items-center justify-between border-b border-white/10 p-6">
          <h2 className="font-display text-2xl font-bold">Your Bag</h2>
          <button onClick={close} className="rounded-full p-2 hover:bg-white/10" aria-label="Close"><X /></button>
        </div>
        <div className="flex-1 space-y-4 overflow-y-auto overflow-x-hidden p-6">
          {lines.length === 0 && <p className="py-10 text-center text-white/50">Your bag is empty. Go treat yourself ✨</p>}
          {lines.map((l) => (
            <div key={l.id} className={leaving === l.id ? "leaving" : "enter-up"}
              onAnimationEnd={(e) => { if (e.animationName === "to-right") { remove(l.id); setLeaving(null); } }}>
              <div className="glass-flat flex gap-4 rounded-2xl p-3">
                <ProductLink id={l.id} onClick={close} aria-label={`View ${l.product.name}`}
                  className="group/img relative h-20 w-20 shrink-0 overflow-hidden rounded-xl bg-white ring-1 ring-white/10 transition hover:ring-white/40">
                  <Image src={l.product.image} alt="" fill className="object-cover transition duration-300 group-hover/img:scale-110" sizes="80px" />
                </ProductLink>
                <div className="flex min-w-0 flex-1 flex-col justify-between">
                  <div className="flex justify-between gap-2">
                    <div className="min-w-0">
                      <ProductLink id={l.id} onClick={close}
                        className="line-clamp-1 text-sm font-medium leading-tight transition hover:text-pink-300 hover:underline underline-offset-4">{l.product.name}</ProductLink>
                      <button onClick={() => void later(l.id)} disabled={moving === l.id}
                        className="mt-1 flex items-center gap-1 text-xs text-white/45 transition hover:text-pink-300 disabled:opacity-60">
                        {moving === l.id ? <Loader2 className="h-3 w-3 animate-spin" /> : <Heart className="h-3 w-3" />} Save for later
                      </button>
                    </div>
                    <button onClick={() => setLeaving(l.id)} className="h-fit text-white/40 hover:text-pink-400" aria-label={`Remove ${l.product.name}`}><Trash2 className="h-4 w-4" /></button>
                  </div>
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 rounded-full bg-white/5 px-2 py-1">
                      <button onClick={() => (l.qty > 1 ? setQty(l.id, l.qty - 1) : setLeaving(l.id))} aria-label="Decrease"><Minus className="h-3 w-3" /></button>
                      <span className="w-5 text-center text-sm">{l.qty}</span>
                      <button onClick={() => setQty(l.id, l.qty + 1)} disabled={l.qty >= l.product.countInStock} className="disabled:opacity-30" aria-label="Increase"><Plus className="h-3 w-3" /></button>
                    </div>
                    <span className="font-semibold">${(l.qty * l.product.price).toFixed(2)}</span>
                  </div>
                </div>
              </div>
            </div>
          ))}

          {saved.length > 0 && (
            <section aria-labelledby="bag-saved" className="border-t border-white/10 pt-5">
              <div className="mb-3 flex items-center justify-between">
                <h3 id="bag-saved" className="flex items-center gap-2 text-sm font-semibold text-white/85">
                  <Heart className="h-3.5 w-3.5 fill-pink-500 text-pink-500" /> Saved for later <span className="font-normal text-white/40">({saved.length})</span>
                </h3>
                <Link href="/saved" onClick={close} className="text-xs text-violet-300 underline-offset-4 hover:underline">View all</Link>
              </div>
              <ul className="space-y-2">
                {saved.slice(0, SAVED_SHOWN).map(({ id, product: p }) => (
                  <li key={id} className="enter-up flex items-center gap-3 rounded-2xl border border-white/[.06] bg-white/[.02] p-2">
                    <ProductLink id={id} onClick={close} aria-label={`View ${p.name}`} className="relative h-14 w-14 shrink-0 overflow-hidden rounded-xl bg-white">
                      <Image src={p.image} alt="" fill sizes="56px" className="object-cover" />
                    </ProductLink>
                    <div className="min-w-0 flex-1">
                      <ProductLink id={id} onClick={close} className="block truncate text-sm transition hover:text-pink-300">{p.name}</ProductLink>
                      <p className="text-xs text-white/50">${p.price.toFixed(2)}{p.countInStock === 0 && <span className="text-pink-400"> · Sold out</span>}</p>
                    </div>
                    <button disabled={p.countInStock === 0} onClick={() => toBag(id)}
                      className="shrink-0 rounded-full bg-white px-3 py-1.5 text-xs font-semibold text-black transition hover:scale-105 disabled:cursor-not-allowed disabled:opacity-30">
                      Move to bag
                    </button>
                    <button onClick={() => void unsave(id)} aria-label={`Remove ${p.name} from your saved items`} className="shrink-0 p-1 text-white/35 transition hover:text-pink-400">
                      <X className="h-4 w-4" />
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
        <div className="border-t border-white/10 p-6">
          <div className="mb-4 flex justify-between text-lg"><span className="text-white/60">Subtotal</span><span className="font-bold">${total.toFixed(2)}</span></div>
          <Link href="/checkout" aria-disabled={!lines.length} onClick={(e) => { if (!lines.length) e.preventDefault(); else close(); }}
            className="group flex w-full items-center justify-center gap-2 rounded-full bg-gradient-to-r from-violet-500 via-pink-500 to-amber-400 py-4 font-semibold transition hover:shadow-[0_0_40px_rgba(255,92,138,.6)] aria-disabled:pointer-events-none aria-disabled:opacity-40">
            Checkout <ArrowRight className="h-4 w-4 transition group-hover:translate-x-1" />
          </Link>
        </div>
      </aside>
    </>
  );
}
