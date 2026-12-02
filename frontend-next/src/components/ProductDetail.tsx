"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { CSSProperties, useState } from "react";
import { ArrowLeft, Heart, Loader2, Minus, Plus, ShieldCheck, ShoppingBag, Star, Truck } from "lucide-react";
import Image from "@/components/ProductImage";
import { useCart } from "@/lib/cart";
import { useCatalog } from "@/lib/catalog";
import { Product } from "@/lib/products";
import { useSaved } from "@/lib/saved";
import ProductCard from "./ProductCard";
import Reviews from "./Reviews";

/** Finds the product, live. `id` is "_" on the shared page that serves products added after the last deploy. */
export default function ProductPage({ id }: { id: string }) {
  const path = usePathname();
  const { find, loaded } = useCatalog();
  const wanted = id === "_" ? path.split("/")[2] ?? "" : id;
  const p = find(wanted);
  if (p) return <ProductDetail key={p.id} p={p} />;
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-4 px-4 text-center">
      {loaded ? (
        <>
          <h1 className="font-display text-3xl font-bold">Product not found</h1>
          <Link href="/#shop" className="text-violet-300 hover:underline">Back to the shop</Link>
        </>
      ) : <Loader2 className="h-6 w-6 animate-spin text-white/50" />}
    </div>
  );
}

function ProductDetail({ p }: { p: Product }) {
  const { add } = useCart();
  const { items } = useCatalog();
  const { has, save, remove } = useSaved();
  const [wantedQty, setQty] = useState(1);
  const saved = has(p.id);
  const out = p.countInStock === 0;
  const qty = Math.min(wantedQty, p.countInStock || 1); // stock can drop while the page is open
  const related = items.filter((x) => x.id !== p.id).slice(0, 4);

  return (
    <div className="relative px-6 pt-32">
      <div className="aurora left-0 top-20 h-[500px] w-[500px]" style={{ background: p.accent }} />
      <div className="relative mx-auto max-w-6xl">
        <Link href="/#shop" className="mb-8 inline-flex items-center gap-2 text-sm text-white/60 hover:text-white"><ArrowLeft className="h-4 w-4" /> Back to shop</Link>
        <div className="grid gap-12 lg:grid-cols-2">
          <div className="enter-photo relative aspect-square overflow-hidden rounded-[2.5rem] bg-white" style={{ boxShadow: `0 40px 120px -30px ${p.accent}` }}>
            <Image src={p.image} alt={p.name} fill preload fetchPriority="high" sizes="(max-width:1024px) 100vw, 552px" className="object-cover" />
            <button onClick={() => void (saved ? remove(p.id) : save(p.id))} aria-pressed={saved}
              aria-label={saved ? `Remove ${p.name} from your saved items` : `Save ${p.name} for later`} title={saved ? "Saved for later" : "Save for later"}
              className="absolute right-5 top-5 grid h-12 w-12 place-items-center rounded-full bg-black/60 backdrop-blur transition hover:scale-110">
              <Heart key={String(saved)} className={`h-5 w-5 ${saved ? "enter-pop fill-pink-500 text-pink-500" : ""}`} />
            </button>
          </div>
          <div className="flex flex-col justify-center">
            {[
              <p key="b" className="text-sm uppercase tracking-[0.3em]" style={{ color: p.accent }}>{p.brand} · {p.category}</p>,
              <h1 key="n" className="font-display mt-3 text-5xl font-extrabold leading-tight md:text-6xl">{p.name}</h1>,
              <p key="t" className="mt-2 text-xl text-white/60">{p.tagline}</p>,
              <div key="r" className="mt-5 flex items-center gap-2">
                {Array.from({ length: 5 }).map((_, i) => <Star key={i} className={`h-5 w-5 ${i < Math.round(p.rating) ? "fill-amber-300 text-amber-300" : "text-white/20"}`} />)}
                <span className="text-sm text-white/50">{p.rating.toFixed(1)} · {p.numReviews} reviews</span>
              </div>,
              <p key="p" className="font-display mt-8 text-6xl font-bold">${p.price.toFixed(2)}</p>,
              <p key="d" className="mt-6 leading-relaxed text-white/70">{p.description}</p>,
              <div key="c" className="mt-10 flex flex-wrap items-center gap-4">
                <div className="glass-flat flex items-center gap-4 rounded-full px-4 py-3">
                  <button onClick={() => setQty(Math.max(1, qty - 1))} aria-label="Decrease"><Minus className="h-4 w-4" /></button>
                  <span className="w-6 text-center font-semibold">{qty}</span>
                  <button onClick={() => setQty(qty + 1)} aria-label="Increase"><Plus className="h-4 w-4" /></button>
                </div>
                <button disabled={out} onClick={() => add(p.id, qty)} className="flex flex-1 items-center justify-center gap-2 rounded-full bg-gradient-to-r from-violet-500 via-pink-500 to-amber-400 px-8 py-4 font-semibold transition hover:shadow-[0_0_50px_rgba(255,92,138,.6)] disabled:cursor-not-allowed disabled:opacity-40">
                  <ShoppingBag className="h-5 w-5" /> {out ? "Sold out" : "Add to bag"}
                </button>
              </div>,
              <div key="s" className="mt-8 grid grid-cols-2 gap-3 text-sm">
                <div className="glass-flat flex items-center gap-3 rounded-2xl p-4"><Truck className="h-5 w-5" style={{ color: p.accent }} /> Free 48h delivery</div>
                <div className="glass-flat flex items-center gap-3 rounded-2xl p-4"><ShieldCheck className="h-5 w-5" style={{ color: p.accent }} /> 2-year warranty</div>
              </div>,
            ].map((el, i) => (
              <div key={i} className="enter-up" style={{ "--d": `${i * 0.08}s` } as CSSProperties}>{el}</div>
            ))}
            <p className={`mt-4 text-sm ${out ? "text-pink-400" : "text-emerald-400"}`}>● {out ? "Out of stock" : `${p.countInStock} in stock`}</p>
          </div>
        </div>

        <Reviews productId={p.id} accent={p.accent} rating={p.rating} count={p.numReviews} />

        <section className="later">
          <h2 className="font-display mb-10 pt-32 text-4xl font-extrabold">You might also love</h2>
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {related.map((r, i) => <ProductCard key={r.id} p={r} i={i} />)}
          </div>
        </section>
      </div>
    </div>
  );
}
