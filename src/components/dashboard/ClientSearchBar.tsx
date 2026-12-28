"use client";

import React, { useRef } from "react";
import { Search, X } from "lucide-react";

interface ClientSearchBarProps {
  value: string;
  placeholder: string;
  onChange: (value: string) => void;
}

export function ClientSearchBar({
  value,
  placeholder,
  onChange,
}: ClientSearchBarProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  return (
    <div className="at-search" role="search">
      <Search className="at-search-icon" aria-hidden="true" />
      <input
        ref={inputRef}
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
        autoComplete="off"
        spellCheck={false}
        className="lot-input"
      />
      {value && (
        <button
          type="button"
          aria-label="Clear search"
          onClick={() => {
            onChange("");
            inputRef.current?.focus();
          }}
          className="at-search-clear"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
