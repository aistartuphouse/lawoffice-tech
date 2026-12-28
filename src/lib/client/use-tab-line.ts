"use client";

import { useLayoutEffect, useRef } from "react";
import { slideTabLine } from "./motion";

/** Put the result on a row of tabs. `open` is the open tab, found in the row by `selector`. */
export function useTabLine<T extends HTMLElement = HTMLElement>(open: string, selector: string) {
  const rowRef = useRef<T>(null);
  const last = useRef<{ open: string; el: HTMLElement } | null>(null);
  useLayoutEffect(() => {
    const el = rowRef.current?.querySelector<HTMLElement>(selector);
    if (!el) return;
    const was = last.current;
    last.current = { open, el };
    if (was && was.open !== open && was.el.isConnected) slideTabLine(was.el.getBoundingClientRect(), el);
  }, [open, selector]);
  return rowRef;
}
