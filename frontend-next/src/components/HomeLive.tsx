"use client";
import { CSSProperties, ReactNode, useEffect, useRef, useState } from "react";
import { ArrowRight } from "lucide-react";
import { fetchCategories, fetchProducts, OFFLINE, toProduct } from "@/lib/api";
import { useCatalog } from "@/lib/catalog";
import { Reveal, SlidingPill, useScrollProgress } from "@/lib/motion";
import { Product, products } from "@/lib/products";
import Image from "./ProductImage";
import Paginate from "./Paginate";
import ProductCard from "./ProductCard";
import ProductLink from "./ProductLink";

/** The parts of the home page that show live products or react to the visitor. */

export function HeroScroll({ children, className }: { children: ReactNode; className: string }) {
  const ref = useScrollProgress<HTMLElement>();
  return <section ref={ref} className={className}>{children}</section>;
}

/** Live version of a showcased product, or another one if it was deleted. */
function usePick() {
  const { items, find } = useCatalog();
  return (i: number) => find(products[i].id) ?? items[i % (items.length || 1)] ?? products[i];
}

export function FloatingPicks() {
  const pick = usePick();
  return [
    { p: pick(1), c: "left-0 top-10", d: 0 },
    { p: pick(4), c: "right-0 bottom-16", d: 1.5 },
  ].map(({ p, c, d }) => (
    <div key={c} className={`bob glass glass-dark absolute ${c} flex items-center gap-3 rounded-2xl p-2 pr-4`} style={{ "--d": `${d}s` } as CSSProperties}>
      <div className="relative h-12 w-12 overflow-hidden rounded-xl bg-white"><Image src={p.image} alt="" fill loading="eager" sizes="48px" className="object-cover" /></div>
      <div><div className="text-xs text-white/50">{p.brand}</div><div className="text-sm font-semibold">${p.price}</div></div>
    </div>
  ));
}

export function Featured() {
  const pick = usePick();
  const featured = pick(3);
  return (
    <div className="grid gap-4 md:grid-cols-3 md:grid-rows-2">
      <Reveal kind="reveal-scale" className="group relative min-h-[420px] overflow-hidden rounded-[2rem] md:col-span-2 md:row-span-2">
        <Image src={featured.image} alt={featured.name} fill sizes="(max-width:768px) 100vw, 740px" className="object-cover transition duration-1000 group-hover:scale-105" />
        <div className="absolute inset-0 bg-gradient-to-t from-black via-black/40 to-transparent" />
        <div className="absolute bottom-0 p-8">
          <span className="rounded-full bg-cyan-400/20 px-3 py-1 text-xs text-cyan-300">{featured.category}</span>
          <h3 className="font-display mt-3 text-4xl font-bold md:text-5xl">{featured.name}</h3>
          <p className="mt-2 text-white/70">{featured.tagline}</p>
          <ProductLink id={featured.id} className="mt-6 inline-flex items-center gap-2 rounded-full bg-white px-6 py-3 text-sm font-semibold text-black transition-all hover:gap-4">From ${featured.price} <ArrowRight className="h-4 w-4" /></ProductLink>
        </div>
      </Reveal>
      {[pick(6), pick(7)].map((p, i) => (
        <Reveal key={i} kind="reveal-right" delay={i * 0.15}>
          <ProductLink id={p.id} className="group relative block h-full min-h-[200px] overflow-hidden rounded-[2rem]">
            <Image src={p.image} alt="" fill sizes="(max-width:768px) 100vw, 360px" className="object-cover transition duration-1000 group-hover:scale-110" />
            <div className="absolute inset-0 bg-gradient-to-t from-black/90 to-transparent" />
            <div className="absolute bottom-0 p-6">
              <h3 className="font-display text-2xl font-bold">{p.name}</h3>
              <p className="text-sm text-white/60">${p.price}</p>
            </div>
          </ProductLink>
        </Reveal>
      ))}
    </div>
  );
}

// What the API is expected to answer, so the grid is never empty while it does.
const newest = [...products].sort((a, b) => Number(b.id) - Number(a.id)).slice(0, 5);
const categories = [...new Set(products.map((p) => p.category))].sort();

export function Catalog({ title }: { title: ReactNode }) {
  const shop = useRef<HTMLElement>(null);
  const [view, setView] = useState({ page: 1, cat: "All" });
  const [shown, setShown] = useState<Product[]>(newest);
  const [pages, setPages] = useState(Math.ceil(products.length / 5));
  const [cats, setCats] = useState(categories);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const { page, cat } = view;

  useEffect(() => { fetchCategories().then(setCats, () => {}); }, []);

  useEffect(() => {
    const ctrl = new AbortController();
    fetchProducts("", page, ctrl.signal, cat).then(
      (d) => { setShown(d.products.map(toProduct)); setPages(d.pages); setError(""); setLoading(false); },
      () => { if (!ctrl.signal.aborted) { setError(OFFLINE); setLoading(false); } },
    );
    return () => ctrl.abort();
  }, [page, cat]);

  const go = (next: Partial<typeof view>) => {
    const to = { ...view, ...next };
    if (to.page === page && to.cat === cat) return;
    setLoading(true);
    setView(to);
  };
  const goTo = (p: number) => {
    go({ page: p });
    shop.current?.scrollIntoView({ behavior: "smooth" });
  };

  return (
    <section id="shop" ref={shop} className="mx-auto max-w-6xl scroll-mt-28 px-6 pt-32">
      <div id="categories" className="flex scroll-mt-28 flex-wrap items-end justify-between gap-4">
        {title}
        {!error && pages > 1 && <p className="mb-12 text-sm text-white/50">Page {page} of {pages}</p>}
      </div>
      <div className="relative mb-10 flex flex-wrap gap-2">
        <SlidingPill active={`${cat}/${cats.length}`} className="rounded-full bg-white" />
        {["All", ...cats].map((c) => (
          <button key={c} onClick={() => go({ cat: c, page: 1 })} data-active={cat === c} aria-pressed={cat === c} className="relative rounded-full px-5 py-2 text-sm transition">
            <span className={cat === c ? "font-semibold text-black" : "text-white/60 hover:text-white"}>{c}</span>
          </button>
        ))}
      </div>
      {error ? (
        <p role="alert" className="glass-flat rounded-3xl p-10 text-center text-pink-400">{error}</p>
      ) : (
        <div aria-busy={loading} className={`grid min-h-[420px] content-start gap-6 transition-opacity sm:grid-cols-2 lg:grid-cols-4 ${loading ? "opacity-40" : ""}`}>
          {shown.map((p, i) => <div key={p.id} className="enter-card"><ProductCard p={p} i={i} /></div>)}
        </div>
      )}
      <div className="mt-12">
        <Paginate page={page} pages={pages} onChange={goTo} />
      </div>
    </section>
  );
}
