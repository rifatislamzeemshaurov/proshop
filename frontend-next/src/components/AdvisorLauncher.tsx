"use client";
import dynamic from "next/dynamic";
import { useCallback, useEffect, useState } from "react";
import { usePresence } from "@/lib/motion";
import AdvisorMark from "./AdvisorMark";

// The chat is not part of the first page. It is fetched once the page is idle, or as soon
// as someone points at the button, so it is ready the moment they open it.
const loadChat = () => import("./AdvisorChat");
const AdvisorChat = dynamic(loadChat, { ssr: false });
const prefetch = () => void loadChat().catch(() => {}); // a failure here is retried on open

export default function AdvisorLauncher() {
  const [open, setOpen] = useState(false);
  const [used, setUsed] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [unread, setUnread] = useState(false);
  const shown = usePresence(open, 220);

  const toggle = useCallback(() => {
    setUsed(true);
    setUnread(false);
    setOpen((o) => !o);
  }, []);
  const close = useCallback(() => setOpen(false), []);
  const onAnswer = useCallback(() => setUnread(true), []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "j") { e.preventDefault(); toggle(); }
    };
    window.addEventListener("keydown", onKey);
    if (!("requestIdleCallback" in window)) return () => window.removeEventListener("keydown", onKey);
    const idle = requestIdleCallback(prefetch, { timeout: 8000 });
    return () => { window.removeEventListener("keydown", onKey); cancelIdleCallback(idle); };
  }, [toggle]);

  return (
    <>
      {/* Hidden, not removed, while the big chat covers it: removing it would replay its entrance. */}
      <button onClick={toggle} onPointerEnter={prefetch} onFocus={prefetch} onTouchStart={prefetch}
        style={{ animationDelay: used ? "0s" : "1s" }} aria-label={open ? "Close advisor" : "Open AI advisor"} aria-expanded={open}
        className={`enter-pop group fixed bottom-6 right-6 z-[75] flex h-14 items-center gap-2.5 rounded-full border border-white/10 bg-[#121019]/95 pl-2 pr-5 text-white shadow-[0_20px_50px_-12px_rgba(124,92,255,.55),inset_0_1px_0_rgba(255,255,255,.08)] transition hover:-translate-y-0.5 active:scale-95 ${open && expanded ? "invisible" : ""}`}>
        <span className="relative">
          <AdvisorMark size={40} />
          {unread && !open && <span className="absolute -right-0.5 -top-0.5 h-3 w-3 rounded-full border-2 border-[#121019] bg-rose-500" />}
        </span>
        <span key={String(open)} className={`${used ? "enter-item" : ""} flex flex-col items-start leading-tight`}>
          <span className="text-[13.5px] font-semibold">{open ? "Close" : "Ask the Advisor"}</span>
          {!open && <span className="text-[11px] text-white/45">Personal shopping, instantly</span>}
        </span>
      </button>
      {/* Stays mounted once used, so a conversation survives closing the panel. */}
      {used && <AdvisorChat open={open} shown={shown} expanded={expanded} onExpand={setExpanded} onClose={close} onAnswer={onAnswer} />}
    </>
  );
}
