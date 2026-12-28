"use client";

import { useEffect, useRef, useState, type KeyboardEvent } from "react";

/**
 * Open state for a dropdown menu: closes on outside click and Escape, moves
 * focus into the menu when it opens, and supports arrow keys between items.
 */
export function useDismissableMenu<T extends HTMLElement = HTMLDivElement>() {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<T>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const items = () =>
      Array.from(
        // Not the picture of a menu that has just closed.
        rootRef.current?.querySelectorAll<HTMLElement>(
          '[role^="menuitem"]:not([data-leaving] *)'
        ) ?? []
      );
    items()[0]?.focus({ preventScroll: true });

    const onPointer = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      triggerRef.current?.focus();
    };
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  function onMenuKeyDown(e: KeyboardEvent<HTMLElement>) {
    if (e.key === "Tab") {
      setOpen(false);
      return;
    }
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (!step && e.key !== "Home" && e.key !== "End") return;
    e.preventDefault();
    const items = Array.from(
      e.currentTarget.querySelectorAll<HTMLElement>('[role^="menuitem"]')
    );
    if (items.length === 0) return;
    const at = items.indexOf(document.activeElement as HTMLElement);
    const next =
      e.key === "Home"
        ? 0
        : e.key === "End"
        ? items.length - 1
        : (at + step! + items.length) % items.length;
    items[next].focus();
  }

  return { open, setOpen, rootRef, triggerRef, onMenuKeyDown };
}
