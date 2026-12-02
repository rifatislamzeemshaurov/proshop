"use client";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { SlidingPill } from "@/lib/motion";

type Props = { page: number; pages: number; onChange: (p: number) => void; size?: "sm" | "md" };

export default function Paginate({ page, pages, onChange, size = "md" }: Props) {
  if (pages <= 1) return null;
  const box = size === "sm" ? "h-8 min-w-8 text-xs" : "h-11 min-w-11 text-sm";
  const icon = size === "sm" ? "h-3.5 w-3.5" : "h-4 w-4";
  const arrow = `glass-flat grid ${box} place-items-center rounded-full transition hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-30`;

  return (
    <nav aria-label="Pagination" className="flex items-center justify-center gap-2">
      <button onClick={() => onChange(page - 1)} disabled={page <= 1} className={arrow} aria-label="Previous page"><ChevronLeft className={icon} /></button>
      <div className="relative flex flex-wrap items-center justify-center gap-2">
        <SlidingPill active={page} className="rounded-full bg-gradient-to-r from-violet-500 via-pink-500 to-amber-400" />
        {Array.from({ length: pages }, (_, i) => i + 1).map((n) => (
          <button key={n} onClick={() => onChange(n)} data-active={n === page} aria-current={n === page ? "page" : undefined}
            className={`relative grid ${box} place-items-center rounded-full px-3 font-semibold transition`}>
            <span className={n === page ? "text-white" : "text-white/60 hover:text-white"}>{n}</span>
          </button>
        ))}
      </div>
      <button onClick={() => onChange(page + 1)} disabled={page >= pages} className={arrow} aria-label="Next page"><ChevronRight className={icon} /></button>
    </nav>
  );
}
