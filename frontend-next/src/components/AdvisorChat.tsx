"use client";
import { CSSProperties, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  ArrowUp, Check, Copy, Gamepad2, Gift, Maximize2, Minimize2, PackageCheck, Plus, RotateCcw, ShieldCheck, Square,
  Star, ThumbsDown, ThumbsUp, Truck, X, type LucideIcon,
} from "lucide-react";
import ProductLink from "@/components/ProductLink";
import { useCart } from "@/lib/cart";
import { useCatalog } from "@/lib/catalog";
import { thumb } from "@/lib/image-loader";
import AdvisorMark from "./AdvisorMark";

/** POST /api/chat { messages: {role, content}[] } -> { reply, productIds? } */
type Msg = { id: string; role: "user" | "assistant"; content: string; productIds?: string[]; at: number; error?: boolean };

const STORAGE_KEY = "advisor-thread-v2";
const MAX_LENGTH = 1000;

const SUGGESTIONS = [
  { icon: Gift, label: "Gift ideas under $100", prompt: "Best gift under $100?" },
  { icon: Gamepad2, label: "Build a gaming setup", prompt: "Compare gaming gear" },
  { icon: PackageCheck, label: "Ready to ship today", prompt: "What's in stock?" },
  { icon: Truck, label: "Shipping & returns", prompt: "Shipping & returns" },
];

const GREETING: Msg = {
  id: "greeting", role: "assistant", at: 0,
  content: "Good to meet you. I'm the ProShop Advisor — I can compare products, match picks to your budget, and check availability in real time.\n\nWhat are you shopping for today?",
};

const message = (m: Omit<Msg, "id" | "at">): Msg => ({ ...m, id: crypto.randomUUID(), at: Date.now() });

/** The saved thread, if it is intact. */
function load(): Msg[] {
  try {
    const saved: unknown = JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? "");
    if (Array.isArray(saved) && saved.length && saved.every((m) => typeof m?.id === "string" && typeof m.content === "string" && (m.role === "user" || m.role === "assistant")))
      return saved as Msg[];
  } catch {}
  return [GREETING];
}

async function askAdvisor(history: Msg[], signal: AbortSignal): Promise<Msg> {
  const res = await fetch("/api/chat", {
    method: "POST", signal,
    headers: { "Content-Type": "application/json" },
    // The advisor only reads the latest few turns.
    body: JSON.stringify({ messages: history.filter((m) => !m.error).slice(-10).map(({ role, content }) => ({ role, content })) }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.detail), { known: [429, 503].includes(res.status) && !!data.detail });
  return message({ role: "assistant", content: data.reply ?? "", productIds: data.productIds });
}

const fmtTime = (t: number) => new Date(t).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

/** Reveals text progressively for a natural streaming feel. */
function Streamed({ text, onDone }: { text: string; onDone: () => void }) {
  const [n, setN] = useState(0);
  useEffect(() => {
    let frame = 0;
    const start = performance.now();
    const step = (now: number) => {
      const next = Math.min(text.length, Math.floor(((now - start) / 16) * 3));
      setN(next);
      if (next < text.length) frame = requestAnimationFrame(step);
      else onDone();
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [text, onDone]);
  return <>{text.slice(0, n)}<span className="ml-0.5 inline-block h-[1.05em] w-[2px] translate-y-[3px] animate-pulse bg-violet-400" /></>;
}

function ProductRow({ id, onNavigate }: { id: string; onNavigate: () => void }) {
  const { add } = useCart();
  const p = useCatalog().find(id);
  if (!p) return null;
  const inStock = p.countInStock > 0;
  return (
    <div className="enter-item group flex items-center gap-3 rounded-xl border border-white/[.07] bg-white/[.03] p-2 pr-2.5 transition hover:border-white/15 hover:bg-white/[.06]">
      <ProductLink id={id} onClick={onNavigate} className="flex min-w-0 flex-1 items-center gap-3">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={thumb(p.image)} alt="" width={48} height={48} className="h-12 w-12 shrink-0 rounded-lg bg-white object-cover" />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[13px] font-medium text-white/95">{p.name}</span>
          <span className="mt-0.5 flex items-center gap-2 text-[11px] text-white/45">
            <span className="flex items-center gap-0.5"><Star className="h-3 w-3 fill-amber-400 text-amber-400" />{p.rating.toFixed(1)}</span>
            <span className="h-0.5 w-0.5 rounded-full bg-white/30" />
            <span className={inStock ? "text-emerald-400/90" : "text-rose-400/90"}>{inStock ? "In stock" : "Sold out"}</span>
          </span>
        </span>
        <span className="text-[13px] font-semibold tabular-nums text-white">${p.price.toFixed(2)}</span>
      </ProductLink>
      <button disabled={!inStock} onClick={() => add(id)} aria-label={`Add ${p.name} to cart`} title="Add to cart"
        className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-white/10 text-white/70 transition hover:border-violet-400/60 hover:bg-violet-500/15 hover:text-white disabled:pointer-events-none disabled:opacity-30">
        <Plus className="h-4 w-4" />
      </button>
    </div>
  );
}

function Message({ m, stream, onNavigate, onRetry, onDone }: { m: Msg; stream: boolean; onNavigate: () => void; onRetry: () => void; onDone: () => void }) {
  const [copied, setCopied] = useState(false);
  const [vote, setVote] = useState<0 | 1 | -1>(0);

  if (m.role === "user")
    return (
      <div className="enter-item flex flex-col items-end">
        <div className="max-w-[82%] rounded-2xl rounded-br-[6px] bg-white px-4 py-2.5 text-[14px] leading-relaxed text-neutral-900 shadow-sm">
          <p className="whitespace-pre-wrap break-words">{m.content}</p>
        </div>
        <span className="mt-1 px-1 text-[10.5px] text-white/30">{fmtTime(m.at)}</span>
      </div>
    );

  return (
    <div className="enter-item group/msg flex gap-3">
      <AdvisorMark size={28} />
      <div className="min-w-0 flex-1 pt-0.5">
        <div className="mb-1 flex items-baseline gap-2">
          <span className="text-[12.5px] font-semibold text-white/90">Advisor</span>
          {m.at > 0 && <span className="text-[10.5px] text-white/30">{fmtTime(m.at)}</span>}
        </div>
        <p className={`whitespace-pre-wrap break-words text-[14px] leading-[1.65] ${m.error ? "text-rose-300/90" : "text-white/80"}`}>
          {stream ? <Streamed text={m.content} onDone={onDone} /> : m.content}
        </p>
        {!stream && m.productIds?.length ? (
          <div className="mt-3 space-y-2">{m.productIds.map((id) => <ProductRow key={id} id={id} onNavigate={onNavigate} />)}</div>
        ) : null}
        {!stream && m.error && (
          <button onClick={onRetry} className="mt-2 inline-flex items-center gap-1.5 rounded-lg border border-white/10 px-2.5 py-1 text-[12px] text-white/70 hover:bg-white/5 hover:text-white">
            <RotateCcw className="h-3 w-3" /> Retry
          </button>
        )}
        {!stream && !m.error && m.id !== "greeting" && (
          <div className="mt-2 flex gap-0.5 opacity-0 transition focus-within:opacity-100 group-hover/msg:opacity-100">
            {[
              { k: "copy", icon: copied ? Check : Copy, label: "Copy", on: () => { void navigator.clipboard?.writeText(m.content); setCopied(true); setTimeout(() => setCopied(false), 1500); }, active: copied },
              { k: "up", icon: ThumbsUp, label: "Helpful", on: () => setVote(vote === 1 ? 0 : 1), active: vote === 1 },
              { k: "down", icon: ThumbsDown, label: "Not helpful", on: () => setVote(vote === -1 ? 0 : -1), active: vote === -1 },
            ].map(({ k, icon: I, label, on, active }) => (
              <button key={k} onClick={on} aria-label={label} title={label}
                className={`grid h-7 w-7 place-items-center rounded-md transition hover:bg-white/[.07] ${active ? "text-violet-300" : "text-white/40 hover:text-white/80"}`}>
                <I className="h-3.5 w-3.5" />
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function HeaderButton({ icon: Icon, label, onClick, className = "grid" }: { icon: LucideIcon; label: string; onClick: () => void; className?: string }) {
  return (
    <button onClick={onClick} title={label} aria-label={label}
      className={`${className} h-8 w-8 place-items-center rounded-lg text-white/45 transition hover:bg-white/[.07] hover:text-white`}>
      <Icon className="h-4 w-4" />
    </button>
  );
}

type Props = { open: boolean; shown: boolean; expanded: boolean; onExpand: (v: boolean) => void; onClose: () => void; onAnswer: () => void };

export default function AdvisorChat({ open, shown, expanded, onExpand, onClose, onAnswer }: Props) {
  const [msgs, setMsgs] = useState<Msg[]>(load); // this component only ever runs in the browser
  const [input, setInput] = useState("");
  const [typing, setTyping] = useState(false);
  const [streamId, setStreamId] = useState<string | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  const sized = useRef(expanded);
  const abort = useRef<AbortController | null>(null);
  const isOpen = useRef(open);
  const busy = typing || !!streamId;

  useEffect(() => { isOpen.current = open; }, [open]);
  useEffect(() => { try { sessionStorage.setItem(STORAGE_KEY, JSON.stringify(msgs)); } catch {} }, [msgs]);
  useEffect(() => () => abort.current?.abort(), []);

  // Opening shows the latest message straight away, without scrolling through the thread.
  useLayoutEffect(() => {
    const el = scroller.current;
    if (open && el) el.scrollTop = el.scrollHeight;
  }, [open]);

  // Follow the conversation, including text as it streams in.
  useEffect(() => {
    const el = scroller.current;
    if (!el || !isOpen.current) return;
    el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
    if (!streamId) return;
    const mo = new MutationObserver(() => { el.scrollTop = el.scrollHeight; });
    mo.observe(el, { subtree: true, childList: true, characterData: true });
    return () => mo.disconnect();
  }, [msgs, typing, streamId]);

  // Growing or shrinking swaps the size in one step (so the text reflows once, not on
  // every frame) and settles in with a quick scale, which the graphics card handles alone.
  useLayoutEffect(() => {
    if (sized.current === expanded) return;
    sized.current = expanded;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    panelRef.current?.animate(
      [{ opacity: 0.6, transform: "scale(.965)" }, { opacity: 1, transform: "none" }],
      { duration: 260, easing: "cubic-bezier(.2,.9,.25,1)" },
    );
  }, [expanded]);

  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => field.current?.focus(), 220);
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => { clearTimeout(t); window.removeEventListener("keydown", onKey); };
  }, [open, onClose]);

  const onDone = useCallback(() => setStreamId(null), []);

  const run = async (history: Msg[]) => {
    const ctrl = new AbortController();
    abort.current = ctrl;
    setTyping(true);
    let answer: Msg;
    try {
      answer = await askAdvisor(history, ctrl.signal);
    } catch (e) {
      if (ctrl.signal.aborted) return;
      answer = message({
        role: "assistant", error: true,
        content: (e as { known?: boolean }).known ? (e as Error).message : "I couldn't reach the advisor service just now. Please check your connection and try again.",
      });
    }
    setMsgs((m) => [...m, answer]);
    setStreamId(isOpen.current ? answer.id : null);
    if (!isOpen.current) onAnswer();
    setTyping(false);
  };

  const send = (text: string) => {
    const content = text.trim().slice(0, MAX_LENGTH);
    if (!content || busy) return;
    const next = [...msgs, message({ role: "user", content })];
    setMsgs(next);
    setInput("");
    void run(next);
  };
  const retry = () => {
    const base = msgs.filter((m) => !m.error);
    setMsgs(base);
    void run(base);
  };
  const stop = () => { abort.current?.abort(); setTyping(false); setStreamId(null); };
  const reset = () => { stop(); setMsgs([GREETING]); };

  // Both sizes keep clear of the navigation bar at the top (6rem down).
  const panel = expanded
    ? "inset-3 sm:inset-auto sm:bottom-6 sm:right-6 sm:h-[min(820px,calc(100dvh-7.5rem))] sm:w-[min(720px,calc(100vw-3rem))]"
    : "bottom-24 right-4 h-[min(660px,calc(100dvh-12rem))] min-h-[300px] w-[calc(100vw-2rem)] max-w-[420px] sm:right-6";

  // Stays mounted once opened, and is only made invisible when closed: reopening is instant,
  // and nothing inside replays its entrance (display: none would restart every animation).
  return (
    <section ref={panelRef} data-open={open} role="dialog" aria-label="AI Advisor chat"
      className={`chat-panel fixed z-[76] flex flex-col overflow-hidden rounded-[22px] border border-white/[.08] bg-[#0c0b12] shadow-[0_40px_120px_-20px_rgba(0,0,0,.9),0_0_0_1px_rgba(255,255,255,.02),inset_0_1px_0_rgba(255,255,255,.06)] ${panel} ${shown ? "" : "pointer-events-none invisible"}`}>
      {/* ambient glow: a gradient, which costs nothing to draw, rather than a blurred shape */}
      <div className="pointer-events-none absolute inset-x-0 -top-28 h-64 bg-[radial-gradient(closest-side,rgba(124,58,237,.17),transparent)]" />

      <header className="relative flex items-center gap-3 border-b border-white/[.06] px-4 py-3.5">
        <AdvisorMark size={36} />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <p className="text-[14.5px] font-semibold tracking-tight">ProShop Advisor</p>
            <span className="rounded-md border border-violet-400/25 bg-violet-500/10 px-1.5 py-px text-[9.5px] font-semibold uppercase tracking-wider text-violet-300">AI</span>
          </div>
          <p className="mt-0.5 flex items-center gap-1.5 text-[11.5px] text-white/45">
            <span className="relative flex h-1.5 w-1.5"><span className="absolute inset-0 animate-ping rounded-full bg-emerald-400 opacity-60" /><span className="h-1.5 w-1.5 rounded-full bg-emerald-400" /></span>
            {typing ? "Thinking…" : "Online · Typically replies in seconds"}
          </p>
        </div>
        <div className="flex items-center gap-0.5">
          <HeaderButton icon={RotateCcw} label="New conversation" onClick={reset} />
          <HeaderButton icon={expanded ? Minimize2 : Maximize2} label={expanded ? "Collapse" : "Expand"} onClick={() => onExpand(!expanded)} className="hidden sm:grid" />
          <HeaderButton icon={X} label="Close" onClick={onClose} />
        </div>
      </header>

      <div ref={scroller} aria-live="polite" className="relative flex-1 overflow-y-auto overscroll-contain px-5 py-6 [scrollbar-color:rgba(255,255,255,.12)_transparent] [scrollbar-width:thin]">
        <div className={`mx-auto space-y-6 ${expanded ? "max-w-[600px]" : ""}`}>
          {msgs.map((m) => (
            <Message key={m.id} m={m} stream={m.id === streamId} onNavigate={onClose} onRetry={retry} onDone={onDone} />
          ))}

          {typing && (
            <div className="enter-fade flex items-center gap-3">
              <AdvisorMark size={28} />
              <div className="flex items-center gap-2 text-[13px] text-white/45">
                <span className="dots flex gap-1">
                  {[0, 1, 2].map((d) => <span key={d} style={{ "--d": `${d * 0.18}s` } as CSSProperties} className="h-1.5 w-1.5 rounded-full bg-violet-300" />)}
                </span>
                Searching the catalogue
              </div>
            </div>
          )}

          {msgs.length === 1 && !busy && (
            <div className="enter-item pl-10" style={{ "--d": ".15s" } as CSSProperties}>
              <p className="mb-2.5 text-[11px] font-medium uppercase tracking-[.08em] text-white/30">Popular requests</p>
              <div className="grid grid-cols-2 gap-2">
                {SUGGESTIONS.map(({ icon: I, label, prompt }) => (
                  <button key={label} onClick={() => send(prompt)}
                    className="group flex items-center gap-2.5 rounded-xl border border-white/[.07] bg-white/[.025] px-3 py-2.5 text-left text-[12.5px] text-white/70 transition hover:border-violet-400/40 hover:bg-violet-500/[.08] hover:text-white">
                    <I className="h-4 w-4 shrink-0 text-violet-300/80 transition group-hover:text-violet-300" />
                    <span className="leading-snug">{label}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      <form onSubmit={(e) => { e.preventDefault(); send(input); }} className="relative border-t border-white/[.06] px-4 pb-3 pt-3">
        <div className={`mx-auto ${expanded ? "max-w-[600px]" : ""}`}>
          <div className="flex items-end gap-2 rounded-2xl border border-white/10 bg-white/[.04] p-1.5 pl-3.5 transition focus-within:border-violet-400/50 focus-within:bg-white/[.06] focus-within:shadow-[0_0_0_4px_rgba(139,92,246,.12)]">
            <textarea
              ref={field} rows={1} value={input} maxLength={MAX_LENGTH}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(input); } }}
              placeholder="Ask about products, budgets, gifts…"
              aria-label="Message the advisor"
              className="max-h-[140px] flex-1 resize-none bg-transparent py-2 text-[14px] leading-relaxed text-white outline-none [field-sizing:content] placeholder:text-white/30"
            />
            {busy ? (
              <button type="button" onClick={stop} aria-label="Stop generating" title="Stop"
                className="grid h-9 w-9 place-items-center rounded-xl border border-white/15 bg-white/[.06] text-white transition hover:bg-white/10">
                <Square className="h-3.5 w-3.5 fill-current" />
              </button>
            ) : (
              <button type="submit" disabled={!input.trim()} aria-label="Send" title="Send (Enter)"
                className="grid h-9 w-9 place-items-center rounded-xl bg-gradient-to-b from-violet-500 to-violet-600 text-white shadow-[inset_0_1px_0_rgba(255,255,255,.25),0_4px_12px_-2px_rgba(124,58,237,.6)] transition hover:brightness-110 disabled:from-white/10 disabled:to-white/10 disabled:text-white/30 disabled:shadow-none">
                <ArrowUp className="h-4 w-4" strokeWidth={2.5} />
              </button>
            )}
          </div>
          <div className="mt-2 flex items-center justify-between px-1 text-[10.5px] text-white/30">
            <span className="flex items-center gap-1"><ShieldCheck className="h-3 w-3" /> Private & secure · AI may make mistakes</span>
            <span className="hidden sm:inline"><kbd className="rounded border border-white/10 px-1 font-sans">Ctrl</kbd> <kbd className="rounded border border-white/10 px-1 font-sans">J</kbd> to toggle</span>
          </div>
        </div>
      </form>
    </section>
  );
}
