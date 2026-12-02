"use client";
import { useEffect } from "react";

/**
 * Keeps the animated design smooth on every machine. Renders nothing.
 *
 * - Decorative loops (glow blobs, rings, shimmer, marquee) pause while they are off
 *   screen, so a page only ever animates what can be seen.
 * - A browser drawing without a graphics card (no driver, acceleration switched off,
 *   a virtual machine) gets the light version of the effects: <html data-lite>, see
 *   globals.css. The answer is remembered, so later pages start in the right mode.
 */
const LOOPS = ".aurora, .orbit, .orbit-back, .bob, .marquee, .border-spin, .text-gradient, .rotator";

function hasGraphicsCard() {
  try {
    const gl = document.createElement("canvas").getContext("webgl", { failIfMajorPerformanceCaveat: true });
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
    return !!gl;
  } catch {
    return true; // can't tell: keep the full design
  }
}

export default function Effects() {
  useEffect(() => {
    const decide = () => {
      const lite = !hasGraphicsCard();
      document.documentElement.toggleAttribute("data-lite", lite);
      try { localStorage.setItem("fx", lite ? "lite" : "full"); } catch {}
    };
    // After the page has painted: it must never delay the first view.
    if ("requestIdleCallback" in window) {
      const id = requestIdleCallback(decide, { timeout: 2000 });
      return () => cancelIdleCallback(id);
    }
    const id = setTimeout(decide, 300);
    return () => clearTimeout(id);
  }, []);

  useEffect(() => {
    const seen = new IntersectionObserver(
      (entries) => { for (const e of entries) e.target.toggleAttribute("data-paused", !e.isIntersecting); },
      { rootMargin: "120px" },
    );
    const watch = () => document.querySelectorAll(LOOPS).forEach((el) => seen.observe(el));
    watch();
    // Pages and products appear without a reload; look again once per frame at most.
    let frame = 0;
    const added = new MutationObserver(() => { frame ||= requestAnimationFrame(() => { frame = 0; watch(); }); });
    added.observe(document.body, { childList: true, subtree: true });
    return () => { seen.disconnect(); added.disconnect(); cancelAnimationFrame(frame); };
  }, []);

  return null;
}
