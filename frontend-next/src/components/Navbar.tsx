"use client";
import dynamic from "next/dynamic";
import Link from "next/link";
import { Heart, LayoutDashboard, Search, ShoppingBag, Sparkles, User } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "@/lib/auth";
import { useCart } from "@/lib/cart";
import { useSaved } from "@/lib/saved";

const SearchOverlay = dynamic(() => import("./SearchOverlay"), { ssr: false });
const icon = "rounded-full p-2 text-white/70 transition hover:bg-white/10 hover:text-white";

export default function Navbar() {
  const { count, setOpen } = useCart();
  const { user } = useAuth();
  const saved = useSaved().items.length;
  const [search, setSearch] = useState(false);
  const [used, setUsed] = useState(false);
  const header = useRef<HTMLElement>(null);

  const openSearch = useCallback(() => { setUsed(true); setSearch(true); }, []);
  const close = useCallback(() => setSearch(false), []);

  useEffect(() => {
    const k = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key === "k") { e.preventDefault(); openSearch(); } };
    // The bar tucks in as the page scrolls: 20px of space above it becomes 10px.
    let frame = 0;
    const onScroll = () => {
      frame ||= requestAnimationFrame(() => {
        frame = 0;
        if (header.current) header.current.style.transform = `translateY(${-Math.min(window.scrollY, 120) / 12}px)`;
      });
    };
    window.addEventListener("keydown", k);
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
    return () => {
      window.removeEventListener("keydown", k);
      window.removeEventListener("scroll", onScroll);
      cancelAnimationFrame(frame);
    };
  }, [openSearch]);

  return (
    <>
      {used && <SearchOverlay open={search} onClose={close} />}
      <header ref={header} className="pointer-events-none fixed inset-x-0 top-0 z-50 px-4 pt-5">
        <nav className="glass pointer-events-auto mx-auto flex max-w-6xl items-center justify-between rounded-full px-5 py-3 shadow-[0_10px_40px_-10px_rgba(124,92,255,.4)]">
          <Link href="/" className="flex items-center gap-2">
            <span className="grid h-8 w-8 place-items-center rounded-full bg-gradient-to-br from-violet-500 via-pink-500 to-amber-400">
              <Sparkles className="h-4 w-4" />
            </span>
            <span className="font-display text-lg font-bold tracking-tight">ProShop</span>
          </Link>
          <div className="hidden items-center gap-8 text-sm text-white/70 md:flex">
            <Link href="/#featured" className="transition hover:text-white">Featured</Link>
            <Link href="/#shop" className="transition hover:text-white">Shop</Link>
            <Link href="/#categories" className="transition hover:text-white">Categories</Link>
            <Link href="/#perks" className="transition hover:text-white">Why us</Link>
          </div>
          <div className="flex items-center gap-1">
            <button onClick={openSearch} className={icon} aria-label="Search"><Search className="h-5 w-5" /></button>
            {user?.isAdmin && <Link href="/admin" className={icon} aria-label="Admin dashboard" title="Admin dashboard"><LayoutDashboard className="h-5 w-5" /></Link>}
            <Link href={user ? "/account" : "/login"} className={icon} aria-label="Account" title={user ? user.name : "Sign in"}><User className="h-5 w-5" /></Link>
            <Link href="/saved" className={`${icon} relative`} title="Saved for later"
              aria-label={saved ? `Saved for later, ${saved} ${saved === 1 ? "item" : "items"}` : "Saved for later"}>
              <Heart className="h-5 w-5" />
              {saved > 0 && (
                <span key={saved} className="enter-pop absolute right-0 top-0 grid h-4 min-w-4 place-items-center rounded-full bg-pink-500 px-1 text-[9px] font-bold leading-none text-white">
                  {saved}
                </span>
              )}
            </Link>
            <button onClick={() => setOpen(true)} className="relative ml-1 flex items-center gap-2 rounded-full bg-white px-4 py-2 text-sm font-semibold text-black transition hover:scale-105" aria-label={`Bag, ${count} ${count === 1 ? "item" : "items"}`}>
              <ShoppingBag className="h-4 w-4" />
              <span className="hidden sm:inline">Bag</span>
              {count > 0 && (
                <span key={count} className="enter-pop absolute -right-1 -top-1 grid h-5 min-w-5 place-items-center rounded-full bg-pink-500 px-1 text-[10px] text-white">
                  {count}
                </span>
              )}
            </button>
          </div>
        </nav>
      </header>
    </>
  );
}
