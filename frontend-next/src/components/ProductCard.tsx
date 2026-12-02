"use client";
import { CSSProperties, PointerEvent, useRef } from "react";
import { Plus, Star } from "lucide-react";
import Image from "@/components/ProductImage";
import ProductLink from "@/components/ProductLink";
import { useCart } from "@/lib/cart";
import { Reveal } from "@/lib/motion";
import { Product } from "@/lib/products";

export default function ProductCard({ p, i }: { p: Product; i: number }) {
  const { add } = useCart();
  const card = useRef<HTMLDivElement>(null);
  const frame = useRef(0);

  // Tilt and spotlight follow the pointer through two CSS variables, at most once per frame.
  const point = (x: number, y: number) => {
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => {
      card.current?.style.setProperty("--x", x.toFixed(3));
      card.current?.style.setProperty("--y", y.toFixed(3));
    });
  };
  const onMove = (e: PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== "mouse") return;
    const r = e.currentTarget.getBoundingClientRect();
    point((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
  };

  return (
    <Reveal kind="reveal-card" delay={(i % 4) * 0.08} style={{ perspective: 1000 }}>
      <div ref={card} onPointerMove={onMove} onPointerLeave={() => point(0.5, 0.5)}
        className="tilt group glass-flat relative overflow-hidden rounded-3xl p-3" style={{ "--accent": p.accent } as CSSProperties}>
        <div className="tilt-glow pointer-events-none absolute inset-0 opacity-0 transition-opacity duration-300 group-hover:opacity-100" />
        <ProductLink id={p.id} tabIndex={-1} aria-hidden>
          <div className="relative aspect-square overflow-hidden rounded-2xl bg-white">
            <Image src={p.image} alt="" fill sizes="(max-width:640px) 90vw, (max-width:1024px) 45vw, 270px" className="object-cover transition duration-700 group-hover:scale-110" />
            <span className="absolute left-3 top-3 rounded-full bg-black/70 px-3 py-1 text-[10px] font-medium uppercase tracking-widest">{p.category}</span>
            {p.countInStock === 0 && <span className="absolute right-3 top-3 rounded-full bg-pink-500 px-3 py-1 text-[10px] font-bold uppercase">Sold out</span>}
          </div>
        </ProductLink>
        <div className="relative p-3" style={{ transform: "translateZ(40px)" }}>
          <div className="flex items-center gap-1 text-xs text-amber-300">
            <Star className="h-3 w-3 fill-current" /> {p.rating.toFixed(1)}
            <span className="text-white/40">· {p.numReviews} reviews</span>
          </div>
          <ProductLink id={p.id}><h3 className="mt-1 line-clamp-1 font-semibold">{p.name}</h3></ProductLink>
          <p className="line-clamp-1 text-sm text-white/50">{p.tagline}</p>
          <div className="mt-4 flex items-center justify-between">
            <span className="font-display text-2xl font-bold">${p.price.toFixed(2)}</span>
            <button disabled={p.countInStock === 0} onClick={() => add(p.id)} aria-label={`Add ${p.name} to bag`}
              className="grid h-11 w-11 place-items-center rounded-full bg-white text-black transition hover:rotate-90 hover:scale-110 disabled:cursor-not-allowed disabled:opacity-30">
              <Plus className="h-5 w-5" />
            </button>
          </div>
        </div>
      </div>
    </Reveal>
  );
}
