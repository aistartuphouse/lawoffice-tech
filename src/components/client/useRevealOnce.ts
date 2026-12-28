"use client";

import { useLayoutEffect, useState, type RefObject } from "react";

/** What has already played its entrance since the page loaded. */
const revealed = new Set<string>();
const TOTAL_MS = 2300;

export type Reveal = { phase: "waiting" } | { phase: "playing"; scrollLeft: number } | null;

/**
 * Plays an entrance once, when the element is first scrolled into view.
 * Without IntersectionObserver, or when the person prefers less motion, this
 * stays null and the finished content is simply shown.
 */
export function useRevealOnce(
  ref: RefObject<HTMLElement | null>,
  id: string,
  ready: boolean
): Reveal {
  const [reveal, setReveal] = useState<Reveal>(null);

  // Before paint, so the finished content never flashes first.
  useLayoutEffect(() => {
    const el = ref.current;
    if (
      !el ||
      !ready ||
      revealed.has(id) ||
      typeof IntersectionObserver === "undefined" ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
      el.closest(".lot-reduced-motion")
    ) {
      return;
    }
    setReveal({ phase: "waiting" });
    let timer: ReturnType<typeof setTimeout> | undefined;
    const observer = new IntersectionObserver(
      ([entry]) => {
        const viewport = entry.rootBounds?.height ?? window.innerHeight;
        const enough =
          entry.intersectionRatio >= 0.35 || entry.intersectionRect.height >= viewport * 0.4;
        if (!entry.isIntersecting || !enough) return;
        observer.disconnect();
        revealed.add(id);
        setReveal({ phase: "playing", scrollLeft: el.scrollLeft });
        timer = setTimeout(() => setReveal(null), TOTAL_MS);
      },
      { threshold: [0, 0.1, 0.2, 0.3, 0.35, 0.5, 0.75, 1] }
    );
    observer.observe(el);
    return () => {
      observer.disconnect();
      clearTimeout(timer);
      setReveal(null);
    };
  }, [ref, id, ready]);

  return reveal;
}
