"use client";

import React, { useId, useLayoutEffect, useRef } from "react";

interface ConfirmNoticeProps {
  /** What will happen, in a sentence or two. */
  children: React.ReactNode;
  confirmLabel: string;
  /** Neither button works while the change is being saved. */
  busy: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

/** Asks before a change, in place on the page. Opens on Cancel, and Escape cancels. */
export function ConfirmNotice({ children, confirmLabel, busy, onConfirm, onCancel }: ConfirmNoticeProps) {
  const textId = useId();
  const boxRef = useRef<HTMLDivElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);

  // Closing in a layout effect runs before removal, so focus returns to where it was.
  useLayoutEffect(() => {
    const box = boxRef.current;
    const from = document.activeElement as HTMLElement | null;
    cancelRef.current?.focus();
    return () => {
      const at = document.activeElement;
      if (at === document.body || box?.contains(at)) from?.focus({ preventScroll: true });
    };
  }, []);

  return (
    <div
      ref={boxRef}
      role="alertdialog"
      aria-label="Please confirm"
      aria-describedby={textId}
      className="cp-notice warn"
      onKeyDown={(e) => {
        if (e.key !== "Escape" || busy) return;
        e.preventDefault();
        e.stopPropagation();
        onCancel();
      }}
    >
      <span id={textId}>{children}</span>
      <button type="button" disabled={busy} onClick={onConfirm}>
        {confirmLabel}
      </button>
      <button ref={cancelRef} type="button" disabled={busy} onClick={onCancel}>
        Cancel
      </button>
    </div>
  );
}
