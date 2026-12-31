"use client";

import { useEffect, useRef } from "react";

/** How much of the focused control may be covered before the floating element gives way. */
const MAX_COVERED = 0.2;

function coveredShare(target: DOMRect, covers: Iterable<Element>): number {
  const area = target.width * target.height;
  if (!area) return 0;
  let covered = 0;
  for (const el of covers) {
    const box = el.getBoundingClientRect();
    const width = Math.min(target.right, box.right) - Math.max(target.left, box.left);
    const height = Math.min(target.bottom, box.bottom) - Math.max(target.top, box.top);
    if (width > 0 && height > 0) covered += width * height;
  }
  return covered / area;
}

/**
 * Put the result on something that floats over the page. While it covers the control
 * that has keyboard focus it carries data-yield, which styles use to let that control
 * show through. `shown` changes whenever what it shows does.
 */
export function useYieldToFocus<T extends HTMLElement = HTMLDivElement>(shown: string) {
  const ref = useRef<T>(null);
  useEffect(() => {
    let frame = 0;
    const check = () => {
      const floating = ref.current;
      if (!floating) return;
      const at = document.activeElement;
      floating.toggleAttribute(
        "data-yield",
        Boolean(at) &&
          at !== document.body &&
          !floating.contains(at) &&
          at!.matches(":focus-visible") &&
          coveredShare(at!.getBoundingClientRect(), floating.children) > MAX_COVERED
      );
    };
    const soon = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(check);
    };
    soon();
    document.addEventListener("focusin", soon);
    document.addEventListener("focusout", soon);
    window.addEventListener("scroll", soon, { capture: true, passive: true });
    window.addEventListener("resize", soon);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("focusin", soon);
      document.removeEventListener("focusout", soon);
      window.removeEventListener("scroll", soon, { capture: true });
      window.removeEventListener("resize", soon);
    };
  }, [shown]);
  return ref;
}
