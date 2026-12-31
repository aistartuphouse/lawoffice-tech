"use client";

import React, { useId, useLayoutEffect, useRef } from "react";
import { X } from "lucide-react";
import { leaveGently } from "@/lib/client/motion";

interface DialogProps {
  title: string;
  /** Set for long content, such as a summary. */
  wide?: boolean;
  className?: string;
  subtitle?: string;
  /** Closing is held back while a change is being saved. */
  busy?: boolean;
  onClose: () => void;
  children: React.ReactNode;
}

export function Dialog({
  title,
  wide = false,
  className = "",
  subtitle,
  busy = false,
  onClose,
  children,
}: DialogProps) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const requestClose = () => {
    if (!busy) onClose();
  };

  // showModal keeps focus inside and makes the page behind it inert. Closing in
  // a layout effect runs before removal, so focus returns to where it was.
  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
    const { overflow } = document.body.style;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = overflow;
      // Before it closes, while there is still something to fade.
      if (dialog) leaveGently(dialog, "dialog");
      dialog?.close();
    };
  }, []);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      className={`lot-modal ad-dialog${wide ? " wide" : ""} ${className}`}
      onCancel={(e) => {
        // Closing a file picker inside sends the same event.
        if (e.target !== e.currentTarget) return;
        e.preventDefault();
        requestClose();
      }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) requestClose();
      }}
    >
      <div className="ad-dialog-body">
        {/* Not the page's banner, which is what a header here would be read as. */}
        <header role="none">
          <div className="min-w-0">
            <h2 id={titleId}>{title}</h2>
            {subtitle && <p>{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={requestClose}
            aria-label="Close"
            className="cp-icon-btn"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </header>
        {children}
      </div>
    </dialog>
  );
}
