"use client";

import React, { useEffect, useId, useRef, useState } from "react";
import type { SourceQuoteAnchor } from "@/lib/domain/types";

const WIDTH = 320;
const GAP = 8;

/**
 * A footnote number that opens its source. Resting on it, or reaching it with the
 * keyboard, shows the quoted words first. On a touch screen a tap opens the source.
 */
export function Citation({
  number,
  anchor,
  pressed,
  onOpen,
}: {
  number: number;
  anchor: SourceQuoteAnchor;
  pressed: boolean;
  onOpen: () => void;
}) {
  const id = useId();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const tipRef = useRef<HTMLSpanElement>(null);
  const timer = useRef(0);
  const [shown, setShown] = useState(false);

  function wait(show: boolean, ms: number) {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setShown(show), ms);
  }
  useEffect(() => () => window.clearTimeout(timer.current), []);

  useEffect(() => {
    const tip = tipRef.current;
    const button = buttonRef.current;
    if (!shown || !tip || !button) return;
    tip.showPopover?.();
    const at = button.getBoundingClientRect();
    const left = at.left + at.width / 2 - tip.offsetWidth / 2;
    const above = at.top - tip.offsetHeight - GAP;
    tip.style.left = `${Math.min(Math.max(left, GAP), window.innerWidth - tip.offsetWidth - GAP)}px`;
    tip.style.top = `${above > GAP ? above : at.bottom + GAP}px`;
    const close = () => setShown(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("scroll", close, { capture: true, passive: true });
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("scroll", close, { capture: true });
      window.removeEventListener("keydown", onKey);
    };
  }, [shown]);

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        onClick={() => {
          wait(false, 0);
          onOpen();
        }}
        onPointerEnter={(e) => e.pointerType === "mouse" && wait(true, 180)}
        onPointerLeave={() => wait(false, 120)}
        onFocus={(e) => e.currentTarget.matches(":focus-visible") && wait(true, 0)}
        onBlur={() => wait(false, 0)}
        aria-label={`Source ${number}: ${anchor.documentName}, page ${anchor.pageNumber}`}
        aria-pressed={pressed}
        aria-describedby={shown ? id : undefined}
        className="cw-note"
      >
        [{number}]
      </button>
      {shown && (
        <span
          ref={tipRef}
          id={id}
          role="tooltip"
          popover="manual"
          style={{ maxWidth: WIDTH }}
          onPointerEnter={() => wait(true, 0)}
          onPointerLeave={() => wait(false, 120)}
          className="cw-tip"
        >
          <q>{anchor.verbatimQuote}</q>
          <span>
            {anchor.documentName}, page {anchor.pageNumber}
          </span>
        </span>
      )}
    </>
  );
}
