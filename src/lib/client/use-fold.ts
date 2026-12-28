"use client";

import { useLayoutEffect, useRef, useState, type RefObject } from "react";
import { flushSync } from "react-dom";
import { prefersLessMotion } from "./motion";

const FOLD_MS = 420;
/** Gentle at both ends, because the page is moving too. */
const FOLD_EASE = "cubic-bezier(0.4, 0, 0.2, 1)";

/**
 * A list that shows its first rows until it is opened. It grows and shrinks
 * smoothly, and as it closes the page moves with it, so the button stays under
 * the pointer and the reader keeps their place.
 */
export function useFold(first: number): {
  listRef: RefObject<HTMLElement | null>;
  buttonRef: RefObject<HTMLButtonElement | null>;
  open: boolean;
  /** Every row is on the page: while it is open, and until it has closed. */
  full: boolean;
  toggle: () => void;
} {
  const listRef = useRef<HTMLElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [full, setFull] = useState(false);
  const from = useRef<number | null>(null);

  function toggle() {
    from.current = listRef.current?.offsetHeight ?? null;
    setOpen(!open);
    if (!open) setFull(true);
  }

  useLayoutEffect(() => {
    const list = listRef.current;
    const start = from.current;
    from.current = null;
    if (!list || start === null) return;

    const extra = open ? [] : ([...list.children].slice(first) as HTMLElement[]);
    for (const row of extra) row.style.display = "none";
    const end = list.offsetHeight;
    for (const row of extra) row.style.display = "";

    const fold = list.animate(
      [
        { height: `${start}px`, overflow: "clip" },
        { height: `${end}px`, overflow: "clip" },
      ],
      { duration: prefersLessMotion() ? 1 : FOLD_MS, easing: FOLD_EASE, fill: "forwards" }
    );

    const button = buttonRef.current;
    const place = button?.getBoundingClientRect().top ?? 0;
    const follow = () => {
      if (!button || open) return;
      window.scrollBy({ top: button.getBoundingClientRect().top - place, behavior: "instant" });
    };
    let frame = requestAnimationFrame(function step() {
      follow();
      frame = requestAnimationFrame(step);
    });
    fold.onfinish = () => {
      cancelAnimationFrame(frame);
      if (!open) flushSync(() => setFull(false));
      fold.cancel();
      follow();
    };
    return () => {
      cancelAnimationFrame(frame);
      fold.cancel();
    };
  }, [open, first]);

  return { listRef, buttonRef, open, full, toggle };
}
