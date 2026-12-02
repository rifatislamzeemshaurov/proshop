"use client";
import { CSSProperties, ElementType, ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";

/**
 * Small helpers for the animations in globals.css. The browser runs those off the
 * main thread, so they stay smooth while the page is busy and cost no script.
 */

// --- Reveal on scroll ---------------------------------------------------------

let observer: IntersectionObserver | undefined;

function reveal(el: Element) {
  observer ??= new IntersectionObserver((entries) => {
    for (const e of entries)
      if (e.isIntersecting) {
        e.target.setAttribute("data-shown", "");
        observer!.unobserve(e.target);
      }
  }, { rootMargin: "0px 0px -40px" });
  observer.observe(el);
  return () => observer!.unobserve(el);
}

type RevealProps = { as?: ElementType; delay?: number; kind?: string; className?: string; style?: CSSProperties; children?: ReactNode; id?: string; tabIndex?: number };

/** Plays its entrance once, the first time it scrolls into view. `kind` picks the movement. */
export function Reveal({ as: Tag = "div", delay = 0, kind = "reveal-up", className = "", style, ...rest }: RevealProps) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => reveal(ref.current!), []);
  return <Tag ref={ref} className={`reveal ${kind} ${className}`} style={{ ...style, "--d": `${delay}s` } as CSSProperties} {...rest} />;
}

// --- Things that open and close --------------------------------------------------

/** Keeps a panel mounted while its closing animation plays. */
export function usePresence(open: boolean, ms: number) {
  const [lingering, setLingering] = useState(false);
  useEffect(() => {
    if (!open) return;
    return () => {
      setLingering(true);
      setTimeout(() => setLingering(false), ms);
    };
  }, [open, ms]);
  return open || lingering;
}

// --- The pill that slides behind the active button ---------------------------------

/** Put inside a `relative` container; it glides behind the child marked data-active. */
export function SlidingPill({ active, className }: { active: string | number; className: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const pill = ref.current!;
    const box = pill.parentElement!;
    const place = () => {
      const el = box.querySelector<HTMLElement>("[data-active=true]");
      if (!el) return void (pill.style.opacity = "0");
      pill.style.cssText = `opacity:1;transform:translate(${el.offsetLeft}px,${el.offsetTop}px);width:${el.offsetWidth}px;height:${el.offsetHeight}px;`;
    };
    place();
    // Only glide after the first placement, and re-place when fonts or the window change sizes.
    const id = requestAnimationFrame(() => pill.setAttribute("data-ready", ""));
    const ro = new ResizeObserver(place);
    ro.observe(box);
    return () => { cancelAnimationFrame(id); ro.disconnect(); };
  }, [active]);
  return <span ref={ref} aria-hidden className={`sliding-pill ${className}`} />;
}

// --- Scroll-linked effects -----------------------------------------------------------

/** Writes how far the element has scrolled past the top of the screen (0 to 1) into --p. */
export function useScrollProgress<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  useEffect(() => {
    const el = ref.current!;
    let frame = 0;
    const update = () => {
      frame = 0;
      const { top, height } = el.getBoundingClientRect();
      el.style.setProperty("--p", Math.min(1, Math.max(0, -top / height)).toFixed(4));
    };
    const onScroll = () => { frame ||= requestAnimationFrame(update); };
    window.addEventListener("scroll", onScroll, { passive: true });
    update();
    return () => { window.removeEventListener("scroll", onScroll); cancelAnimationFrame(frame); };
  }, []);
  return ref;
}
