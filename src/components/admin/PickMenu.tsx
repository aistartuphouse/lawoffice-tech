"use client";

import React, { useLayoutEffect, useRef, useState } from "react";
import { Check, ChevronDown } from "lucide-react";
import { useDismissableMenu } from "@/components/client/useDismissableMenu";
import { Leaves } from "@/components/ui/Leaves";

interface PickMenuProps<T extends string | number> {
  /** What is chosen now, as the button shows it. */
  text: string;
  /** What the button does, for screen readers. */
  label: string;
  /** One line above the choices, about what choosing does. */
  note: string;
  value: T;
  options: ReadonlyArray<readonly [value: T, label: string]>;
  busy?: boolean;
  className?: string;
  onPick: (value: T) => void;
}

/** A value in a table that is changed by choosing another from a menu. */
export function PickMenu<T extends string | number>({
  text,
  label,
  note,
  value,
  options,
  busy = false,
  className = "",
  onPick,
}: PickMenuProps<T>) {
  const { open, setOpen, rootRef, triggerRef, onMenuKeyDown } = useDismissableMenu();
  const menuRef = useRef<HTMLDivElement>(null);
  const [up, setUp] = useState(false);

  // Opens upwards when the bottom of the window is too near.
  useLayoutEffect(() => {
    const menu = menuRef.current;
    const trigger = triggerRef.current;
    if (!open || !menu || !trigger) return setUp(false);
    const { top, bottom } = trigger.getBoundingClientRect();
    const needed = menu.offsetHeight + 14;
    setUp(bottom + needed > window.innerHeight && top > needed + 70);
  }, [open, triggerRef]);

  return (
    <div ref={rootRef} className={`ad-pick ${className}`}>
      <button
        ref={triggerRef}
        type="button"
        disabled={busy}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={label}
        onClick={() => setOpen((v) => !v)}
        className="ad-role-btn"
      >
        {text}
        <ChevronDown aria-hidden="true" />
      </button>
      {open && (
        <div
          ref={menuRef}
          role="menu"
          aria-label={label}
          onKeyDown={onMenuKeyDown}
          className={`cp-menu ja-dropdown-in${up ? " up" : ""}`}
        >
          <Leaves like="menu" />
          <p className="ad-pick-note">{note}</p>
          {options.map(([id, name]) => (
            <button
              key={id}
              type="button"
              role="menuitemradio"
              aria-checked={id === value}
              onClick={() => {
                setOpen(false);
                triggerRef.current?.focus();
                if (id !== value) onPick(id);
              }}
              className="cp-menu-item"
            >
              <span>{name}</span>
              {id === value && <Check className="h-4 w-4" aria-hidden="true" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
