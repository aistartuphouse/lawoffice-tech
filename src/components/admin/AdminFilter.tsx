"use client";

import React from "react";

interface AdminFilterProps<T extends string> {
  label: string;
  name?: string;
  value: T | "";
  /** The first entry is what an empty value means, e.g. ["", "All users"]. */
  options: ReadonlyArray<readonly [value: T | "", label: string]>;
  onChange: (value: T | "") => void;
}

export function AdminFilter<T extends string>({
  label,
  name,
  value,
  options,
  onChange,
}: AdminFilterProps<T>) {
  return (
    <label className="ad-filter">
      <span>{label}</span>
      <select
        name={name}
        value={value}
        onChange={(e) => onChange(e.target.value as T | "")}
        className="lot-input"
      >
        {options.map(([id, text]) => (
          <option key={id} value={id}>
            {text}
          </option>
        ))}
      </select>
    </label>
  );
}
