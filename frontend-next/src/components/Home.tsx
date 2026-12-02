import Link from "next/link";
import { ArrowRight, Headphones, RefreshCcw, ShieldCheck, Truck, Zap } from "lucide-react";
import { CSSProperties } from "react";
import { Reveal } from "@/lib/motion";
import { photos } from "@/lib/photos";
import Image from "./ProductImage";
import { Catalog, Featured, FloatingPicks, HeroScroll } from "./HomeLive";

// Everything here is plain HTML built in advance. Only the parts that show live
// products or react to the visitor (HomeLive) need script.

const d = (seconds: number) => ({ "--d": `${seconds}s` }) as CSSProperties;

const PERKS = [
  [Truck, "Free shipping", "On every order over $50"],
  [ShieldCheck, "2-year warranty", "Peace of mind, built in"],
  [RefreshCcw, "30-day returns", "No questions asked"],
  [Headphones, "24/7 support", "Real humans, always"],
] as const;

export default function Home() {
  return (
    <>
      {/* HERO */}
      <HeroScroll className="relative flex min-h-screen items-center overflow-hidden px-6 pt-28">
        <div className="grid-lines absolute inset-0" />
        <div className="aurora left-[-10%] top-[10%] h-[500px] w-[500px] bg-violet-600" />
        <div className="aurora right-[-10%] top-[30%] h-[450px] w-[450px] bg-pink-600" style={{ animationDelay: "-5s" }} />
        <div className="aurora bottom-[-20%] left-[30%] h-[400px] w-[400px] bg-amber-500/70" style={{ animationDelay: "-9s" }} />

        <div className="hero-fade relative z-10 mx-auto grid w-full max-w-6xl items-center gap-12 lg:grid-cols-2">
          <div>
            <div className="enter-up glass-flat border-spin inline-flex items-center gap-2 rounded-full px-4 py-1.5 text-xs">
              <Zap className="h-3 w-3 text-amber-300" /> New season drop — up to 40% off
            </div>
            <h1 className="font-display mt-6 text-6xl font-extrabold leading-[0.95] tracking-tight sm:text-7xl lg:text-8xl" aria-label="Shop the future. Sound. Play. Vision.">
              <span aria-hidden>
                {/* whole words, so a line can break between them but never inside one */}
                {[["Shop", 0], ["the", 5]].map(([word, at]) => (
                  <span key={word} className="inline-block whitespace-nowrap pr-[.28em]">
                    {[...(word as string)].map((c, i) => <span key={i} className="enter-letter inline-block" style={d(0.1 + (Number(at) + i) * 0.04)}>{c}</span>)}
                  </span>
                ))}
                <br />
                <span className="rotator">
                  {["Future.", "Sound.", "Play.", "Vision."].map((w, i) => (
                    <span key={w} className="text-gradient" style={d(i * 2.4)}>{w}</span>
                  ))}
                </span>
              </span>
            </h1>
            <p className="enter-fade mt-6 max-w-md text-lg text-white/60" style={d(0.8)}>
              Hand-picked, next-gen tech. Engineered to impress, delivered to your door in 48 hours.
            </p>
            <div className="enter-up mt-10 flex flex-wrap gap-4" style={d(1)}>
              <Link href="#shop" className="group relative overflow-hidden rounded-full bg-white px-8 py-4 font-semibold text-black">
                <span className="relative z-10 flex items-center gap-2 transition group-hover:text-white">Shop now <ArrowRight className="h-4 w-4 transition group-hover:translate-x-1" /></span>
                <span className="absolute inset-0 -translate-x-full bg-gradient-to-r from-violet-500 via-pink-500 to-amber-400 transition duration-500 group-hover:translate-x-0" />
              </Link>
              <Link href="#featured" className="glass-flat rounded-full px-8 py-4 font-semibold transition hover:bg-white/10">Explore drop</Link>
            </div>
            <div className="mt-12 flex gap-10">
              {[["50K+", "Happy buyers"], ["4.9★", "Avg rating"], ["48h", "Delivery"]].map(([n, l], i) => (
                <div key={l} className="enter-up" style={d(1.2 + i * 0.1)}>
                  <div className="font-display text-3xl font-bold">{n}</div>
                  <div className="text-xs uppercase tracking-widest text-white/40">{l}</div>
                </div>
              ))}
            </div>
          </div>

          <div className="hero-drift relative mx-auto aspect-square w-full max-w-[520px]">
            <div className="orbit absolute inset-0 rounded-full border border-dashed border-white/20" />
            <div className="orbit-back absolute inset-8 rounded-full border border-white/10" />
            <div className="enter-media absolute inset-16 overflow-hidden rounded-[3rem] bg-white shadow-[0_40px_120px_-20px_rgba(124,92,255,.8)]" style={d(0.3)}>
              <Image src={`/img/${photos.airpods}`} alt="AirPods" fill preload fetchPriority="high" className="object-cover" sizes="(max-width:600px) 70vw, 392px" />
            </div>
            <FloatingPicks />
          </div>
        </div>
      </HeroScroll>

      {/* MARQUEE */}
      <div className="relative -rotate-2 overflow-hidden border-y border-white/10 bg-gradient-to-r from-violet-600 via-pink-600 to-amber-500 py-4" aria-hidden>
        <div className="marquee flex w-max gap-12 whitespace-nowrap">
          {Array.from({ length: 2 }).flatMap((_, k) =>
            ["FREE SHIPPING", "★", "NEW ARRIVALS", "★", "2-YEAR WARRANTY", "★", "48H DELIVERY", "★", "30-DAY RETURNS", "★"].map((t, i) => (
              <span key={`${k}-${i}`} className="font-display text-2xl font-extrabold tracking-tight">{t}</span>
            ))
          )}
        </div>
      </div>

      {/* FEATURED BENTO */}
      <section id="featured" className="mx-auto max-w-6xl scroll-mt-28 px-6 pt-32">
        <SectionTitle kicker="The drop" title="Featured this week" />
        <Featured />
      </section>

      {/* CATEGORIES + SHOP */}
      <Catalog title={<SectionTitle kicker="Catalog" title="Shop everything" />} />

      {/* PERKS */}
      <section id="perks" className="later mx-auto max-w-6xl scroll-mt-28 px-6 pt-32">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {PERKS.map(([Icon, title, text], i) => (
            <Reveal key={title} delay={i * 0.1}>
              <div className="glass-flat group h-full rounded-3xl p-6 transition hover:-translate-y-2 hover:bg-white/10">
                <div className="grid h-12 w-12 place-items-center rounded-2xl bg-gradient-to-br from-violet-500 to-pink-500 transition group-hover:rotate-12"><Icon className="h-6 w-6" /></div>
                <h3 className="mt-5 font-semibold">{title}</h3>
                <p className="text-sm text-white/50">{text}</p>
              </div>
            </Reveal>
          ))}
        </div>
      </section>

      {/* CTA */}
      <section className="later mx-auto max-w-6xl px-6 pt-32">
        <div className="border-spin relative overflow-hidden rounded-[2.5rem] bg-[#0d0a18] p-12 text-center md:p-20">
          <div className="aurora left-1/4 top-0 h-72 w-72 bg-violet-600" />
          <div className="aurora bottom-0 right-1/4 h-72 w-72 bg-pink-600" />
          <h2 className="font-display relative text-5xl font-extrabold md:text-7xl">Upgrade your <span className="text-gradient">everything.</span></h2>
          <p className="relative mx-auto mt-4 max-w-lg text-white/60">Members get early access to drops, exclusive pricing and free express delivery.</p>
          <Link href="#shop" className="relative mt-8 inline-flex items-center gap-2 rounded-full bg-white px-8 py-4 font-semibold text-black transition hover:scale-105">Become a member <ArrowRight className="h-4 w-4" /></Link>
        </div>
      </section>
    </>
  );
}

function SectionTitle({ kicker, title }: { kicker: string; title: string }) {
  return (
    <Reveal className="mb-12">
      <p className="text-sm uppercase tracking-[0.3em] text-pink-400">{kicker}</p>
      <h2 className="font-display mt-2 text-5xl font-extrabold tracking-tight md:text-6xl">{title}</h2>
    </Reveal>
  );
}
