"use client";

import React, { useState } from "react";
import { Search } from "lucide-react";
import { searchClients } from "@/lib/attorney/practice";
import type { LinkedClient } from "@/lib/domain/types";

interface IntakeClientPickerProps {
  clients: LinkedClient[];
  choice: "existing" | "new";
  selected?: LinkedClient;
  locked: boolean;
  onChoiceChange: (choice: "existing" | "new") => void;
  onSelect: (client?: LinkedClient) => void;
}

/** Lets an attorney open a case for a client they already have, or a new one. */
export function IntakeClientPicker({
  clients,
  choice,
  selected,
  locked,
  onChoiceChange,
  onSelect,
}: IntakeClientPickerProps) {
  const [query, setQuery] = useState("");
  const matching = searchClients(clients, query);

  return (
    <fieldset disabled={locked} className="space-y-3">
      <legend className="sr-only">Existing or new client</legend>
      <div className="flex flex-wrap gap-x-6 gap-y-1">
        {(
          [
            ["existing", "Existing client"],
            ["new", "New client"],
          ] as const
        ).map(([value, label]) => (
          <label
            key={value}
            className="inline-flex min-h-9 cursor-pointer items-center gap-2 text-base text-[var(--ja-ink)]"
          >
            <input
              type="radio"
              name="intake-client-choice"
              checked={choice === value}
              onChange={() => onChoiceChange(value)}
              className="h-4 w-4 accent-[var(--ja-gold)]"
            />
            {label}
          </label>
        ))}
      </div>

      {choice === "existing" &&
        (selected ? (
          <div className="flex items-center justify-between gap-3 rounded-lg border border-[var(--ja-gold)]/50 bg-[var(--ja-bg0)] px-3 py-2.5">
            <div className="min-w-0">
              <p className="ja-wrap text-base font-semibold text-[var(--ja-ink)]">
                {selected.fullName}
              </p>
              <p className="ja-wrap text-[15px] text-[var(--ja-muted)]">{selected.email}</p>
            </div>
            {!locked && (
              <button
                type="button"
                onClick={() => onSelect(undefined)}
                className="min-h-9 shrink-0 px-2 text-[15px] font-semibold text-[var(--ja-gold)] hover:underline"
              >
                Change
              </button>
            )}
          </div>
        ) : (
          <div>
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--ja-muted)]"
                aria-hidden="true"
              />
              <input
                id="intake-client-search"
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                // Enter here means "search", not "create the case".
                onKeyDown={(e) => {
                  if (e.key === "Enter") e.preventDefault();
                }}
                aria-label="Search your clients by name or email"
                placeholder="Search by name or email"
                autoComplete="off"
                className="lot-input has-icon"
              />
            </div>
            <ul
              aria-label="Your clients"
              className="mt-2 max-h-56 overflow-y-auto rounded-lg border border-[var(--ja-line)] bg-[var(--ja-bg0)]"
            >
              {matching.map((client) => (
                <li key={client.id}>
                  <button
                    type="button"
                    onClick={() => onSelect(client)}
                    className="flex min-h-11 w-full flex-wrap items-center gap-x-3 px-3 py-2 text-left hover:bg-[var(--ja-bg2)]"
                  >
                    <span className="ja-wrap text-base font-semibold text-[var(--ja-gold)]">
                      {client.fullName}
                    </span>
                    <span className="ja-wrap text-[15px] text-[var(--ja-muted)]">
                      {client.email}
                    </span>
                  </button>
                </li>
              ))}
              {matching.length === 0 && (
                <li className="px-3 py-3 text-[15px] text-[var(--ja-muted)]">
                  No matching clients. Choose “New client” to add one.
                </li>
              )}
            </ul>
          </div>
        ))}
    </fieldset>
  );
}
