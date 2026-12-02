"use client";
import Link from "next/link";
import { CSSProperties, ReactNode } from "react";
import { ArrowRight, Heart, Loader2, RotateCcw, ShoppingBag, Trash2 } from "lucide-react";
import Image from "@/components/ProductImage";
import ProductLink from "@/components/ProductLink";
import { useAuth } from "@/lib/auth";
import { useCart } from "@/lib/cart";
import { useSaved } from "@/lib/saved";

const fmtDate = (d: string) => new Date(d).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });

function Card({ icon, title, text, action }: { icon: ReactNode; title: string; text: string; action: ReactNode }) {
  return (
    <div className="enter-up glass-flat mx-auto flex max-w-lg flex-col items-center gap-4 rounded-3xl px-8 py-12 text-center">
      <span className="grid h-14 w-14 place-items-center rounded-2xl bg-gradient-to-br from-violet-500 to-pink-500">{icon}</span>
      <h2 className="font-display text-2xl font-bold">{title}</h2>
      <p className="max-w-sm text-white/60">{text}</p>
      {action}
    </div>
  );
}

export default function SavedList() {
  const { user, ready } = useAuth();
  const { items, ready: loaded, failed, remove, reload } = useSaved();
  const { add } = useCart();
  const button = "inline-flex items-center gap-2 rounded-full bg-white px-6 py-3 font-semibold text-black transition hover:scale-105";

  /** Into the bag, and off this list: it is no longer "for later". */
  const toBag = (id: string) => {
    add(id);
    void remove(id, true);
  };

  let body;
  if (!ready || (user && !loaded)) {
    body = <div className="flex justify-center py-24"><Loader2 className="h-6 w-6 animate-spin text-white/50" /></div>;
  } else if (!user) {
    body = (
      <Card icon={<Heart className="h-6 w-6" />} title="Sign in to see your saved items"
        text="Tap the heart on any product, or “Save for later” in your bag, and it waits for you here, on every device you use."
        action={<Link href={`/login?next=${encodeURIComponent("/saved")}`} className={button}>Sign in <ArrowRight className="h-4 w-4" /></Link>} />
    );
  } else if (failed) {
    body = (
      <Card icon={<RotateCcw className="h-6 w-6" />} title="Your saved items didn't load"
        text="We couldn't reach the store just now. Please check your connection and try again."
        action={<button onClick={reload} className={button}>Try again</button>} />
    );
  } else if (!items.length) {
    body = (
      <Card icon={<Heart className="h-6 w-6" />} title="Nothing saved yet"
        text="Tap the heart on a product, or “Save for later” in your bag, to keep it here until you're ready."
        action={<Link href="/#shop" className={button}>Browse the shop <ArrowRight className="h-4 w-4" /></Link>} />
    );
  } else {
    body = (
      <ul className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
        {items.map(({ id, savedAt, product: p }, i) => {
          const out = p.countInStock === 0;
          return (
            <li key={id} className="enter-card glass-flat flex flex-col rounded-3xl p-3" style={{ "--d": `${Math.min(i, 8) * 0.05}s` } as CSSProperties}>
              <ProductLink id={id} aria-label={`View ${p.name}`} className="group relative block aspect-[4/3] overflow-hidden rounded-2xl bg-white">
                <Image src={p.image} alt="" fill sizes="(max-width:640px) 92vw, (max-width:1024px) 45vw, 360px" className="object-cover transition duration-700 group-hover:scale-105" />
                <span className="absolute left-3 top-3 rounded-full bg-black/70 px-3 py-1 text-[10px] font-medium uppercase tracking-widest">{p.category}</span>
                {out && <span className="absolute right-3 top-3 rounded-full bg-pink-500 px-3 py-1 text-[10px] font-bold uppercase">Sold out</span>}
              </ProductLink>
              <div className="flex flex-1 flex-col p-3">
                <ProductLink id={id}><h2 className="line-clamp-1 font-semibold transition hover:text-pink-300">{p.name}</h2></ProductLink>
                <p className="line-clamp-1 text-sm text-white/50">{p.tagline}</p>
                <div className="mt-3 flex items-center justify-between gap-3">
                  <span className="font-display text-2xl font-bold">${p.price.toFixed(2)}</span>
                  <span className={`text-xs ${out ? "text-pink-400" : "text-emerald-400"}`}>● {out ? "Out of stock" : `${p.countInStock} in stock`}</span>
                </div>
                <div className="mt-4 flex gap-2">
                  <button disabled={out} onClick={() => toBag(id)}
                    className="flex flex-1 items-center justify-center gap-2 rounded-full bg-gradient-to-r from-violet-500 via-pink-500 to-amber-400 px-4 py-3 text-sm font-semibold transition hover:shadow-[0_0_40px_rgba(255,92,138,.5)] disabled:cursor-not-allowed disabled:opacity-40">
                    <ShoppingBag className="h-4 w-4" /> {out ? "Sold out" : "Move to bag"}
                  </button>
                  <button onClick={() => void remove(id)} aria-label={`Remove ${p.name} from your saved items`} title="Remove"
                    className="grid h-11 w-11 shrink-0 place-items-center rounded-full border border-white/15 text-white/60 transition hover:border-pink-400/60 hover:text-pink-300">
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
                <p className="mt-3 text-xs text-white/35">Saved {fmtDate(savedAt)}</p>
              </div>
            </li>
          );
        })}
      </ul>
    );
  }

  return (
    <section className="mx-auto min-h-[70vh] max-w-6xl px-4 pb-24 pt-32">
      <div className="enter-up mb-10">
        <p className="text-sm uppercase tracking-[0.3em] text-pink-400">Your list</p>
        <h1 className="font-display mt-2 text-5xl font-extrabold tracking-tight md:text-6xl">Saved for later</h1>
        {user && loaded && !failed && items.length > 0 && (
          <p className="mt-3 text-white/50">{items.length} {items.length === 1 ? "item is" : "items are"} waiting for you. Prices and stock are live.</p>
        )}
      </div>
      {body}
    </section>
  );
}
