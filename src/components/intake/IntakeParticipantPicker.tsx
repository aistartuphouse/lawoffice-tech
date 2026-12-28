"use client";

import React, { useState } from "react";
import { Search, X } from "lucide-react";
import { useAdminFetch, useSettledUrl } from "@/components/admin/useAdminFetch";
import {
  ASSIGNABLE_ACCESS,
  relationshipLabel,
  ROLE_LABEL,
  type AssignableAccess,
  type DirectoryUser,
  type UserPage,
} from "@/lib/admin/directory";

export interface IntakeParticipant {
  user: DirectoryUser;
  accessRole: AssignableAccess;
}

interface IntakeParticipantPickerProps {
  participants: IntakeParticipant[];
  currentUserId: string;
  /** Once the case exists, the people on it are changed from the case. */
  locked: boolean;
  onAdd: (user: DirectoryUser) => void;
  onChange: (participants: IntakeParticipant[]) => void;
}

/** Lets an administrator choose who a new case belongs to before saving it. */
export function IntakeParticipantPicker({
  participants,
  currentUserId,
  locked,
  onAdd,
  onChange,
}: IntakeParticipantPickerProps) {
  const [query, setQuery] = useState("");

  return (
    <fieldset
      disabled={locked}
      className="space-y-3"
    >
      <legend className="sr-only">People on this case</legend>
      <div>
        <h3 className="text-[19px] font-semibold text-[var(--ja-ink)]">
          People on this case
        </h3>
        <p className="text-[15px] text-[var(--ja-muted)]">
          You will own the case. Everyone listed here can open it as soon as it is
          created.
        </p>
      </div>

      {participants.length > 0 && (
        <ul aria-label="People added" className="space-y-2">
          {participants.map(({ user, accessRole }) => {
            const choices = ASSIGNABLE_ACCESS[user.role];
            return (
              <li
                key={user.id}
                className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-[var(--ja-cyan)]/40 bg-[var(--ja-bg0)] px-3 py-2"
              >
                <div className="min-w-0 flex-1 basis-48">
                  <p className="ja-wrap text-base font-semibold text-[var(--ja-ink)]">
                    {user.fullName}
                  </p>
                  <p className="ja-wrap text-[15px] text-[var(--ja-muted)]">
                    {user.email} · {ROLE_LABEL[user.role]}
                  </p>
                </div>
                {choices.length > 1 ? (
                  <select
                    aria-label={`Access for ${user.fullName}`}
                    value={accessRole}
                    onChange={(e) =>
                      onChange(
                        participants.map((p) =>
                          p.user.id === user.id
                            ? { ...p, accessRole: e.target.value as AssignableAccess }
                            : p
                        )
                      )
                    }
                    className="min-h-9 rounded-lg border border-[var(--ja-line-strong)] bg-[var(--ja-bg0)] px-2 text-[15px] text-[var(--ja-ink)]"
                  >
                    {choices.map((choice) => (
                      <option key={choice} value={choice}>
                        {relationshipLabel(choice, user.role)}
                      </option>
                    ))}
                  </select>
                ) : (
                  <span className="text-[15px] text-[var(--ja-muted)]">
                    {relationshipLabel(choices[0], user.role)}
                  </span>
                )}
                {!locked && (
                  <button
                    type="button"
                    aria-label={`Remove ${user.fullName}`}
                    onClick={() =>
                      onChange(participants.filter((p) => p.user.id !== user.id))
                    }
                    className="cp-icon-btn"
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {!locked && (
        <div>
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--ja-muted)]"
              aria-hidden="true"
            />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              // Enter here means "search", not "create the case".
              onKeyDown={(e) => {
                if (e.key === "Enter") e.preventDefault();
              }}
              aria-label="Add a client, attorney or staff member by name or email"
              placeholder="Add a client, attorney or staff member by name or email"
              autoComplete="off"
              className="lot-input has-icon"
            />
          </div>
          {query.trim() && (
            <Matches
              query={query.trim()}
              exclude={[currentUserId, ...participants.map((p) => p.user.id)]}
              onPick={(user) => {
                onAdd(user);
                setQuery("");
              }}
            />
          )}
        </div>
      )}
    </fieldset>
  );
}

function Matches({
  query,
  exclude,
  onPick,
}: {
  query: string;
  exclude: string[];
  onPick: (user: DirectoryUser) => void;
}) {
  const params = new URLSearchParams({
    search: query,
    status: "active",
    pageSize: "20",
  });
  const { data, status } = useAdminFetch<UserPage>(
    useSettledUrl(`/api/admin/users?${params}`, query)
  );
  const users = data?.users.filter((u) => !exclude.includes(u.id));
  const message =
    status === "failed"
      ? "We couldn't search accounts. Please try again."
      : !users
      ? "Searching…"
      : users.length === 0
      ? "No other active account matches."
      : null;

  return (
    <ul
      aria-label="Matching accounts"
      className="mt-2 max-h-56 overflow-y-auto rounded-lg border border-[var(--ja-line)] bg-[var(--ja-bg0)]"
    >
      {message ? (
        <li role="status" className="px-3 py-3 text-[15px] text-[var(--ja-muted)]">
          {message}
        </li>
      ) : (
        users?.map((user) => (
          <li key={user.id}>
            <button
              type="button"
              onClick={() => onPick(user)}
              className="flex min-h-11 w-full flex-wrap items-center gap-x-3 px-3 py-2 text-left hover:bg-[var(--ja-bg2)]"
            >
              <span className="ja-wrap text-base font-semibold text-[var(--ja-cyan)]">
                {user.fullName}
              </span>
              <span className="ja-wrap text-[15px] text-[var(--ja-muted)]">
                {user.email} · {ROLE_LABEL[user.role]}
              </span>
            </button>
          </li>
        ))
      )}
    </ul>
  );
}
