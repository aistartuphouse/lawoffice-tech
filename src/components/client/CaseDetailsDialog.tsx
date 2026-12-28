"use client";

import React, { useState } from "react";
import { Dialog } from "@/components/ui/Dialog";
import { sendCaseChange } from "@/lib/client/use-analysis-sync";
import type { Matter, MatterWorkspace } from "@/lib/domain/types";

/** The case's name, and for counsel its court and docket number. */
export function CaseDetailsDialog({
  matter,
  counsel,
  hint,
  onSaved,
  onClose,
}: {
  matter: Matter;
  counsel: boolean;
  /** For example the venue Steve suggests, shown as a suggestion. */
  hint?: string;
  onSaved: (ws: MatterWorkspace) => void | Promise<void>;
  onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const details = Object.fromEntries(new FormData(e.currentTarget));
    setBusy(true);
    const result = await sendCaseChange(
      `/api/matters/${matter.id}`,
      "PATCH",
      { details },
      "Your changes weren't saved. Please try again."
    );
    if (result.workspace) {
      await onSaved(result.workspace);
      onClose();
      return;
    }
    setBusy(false);
    setError(result.error ?? "Your changes weren't saved. Please try again.");
  }

  return (
    <Dialog title={counsel ? "Case details" : "Case name"} busy={busy} onClose={onClose}>
      <form onSubmit={save} className="sh-form">
        {hint && <p className="cw-hint">{hint}</p>}
        <label>
          Case name
          <input
            name="title"
            required
            maxLength={160}
            defaultValue={matter.title}
            className="lot-input"
          />
        </label>
        {counsel && (
          <>
            <label>
              Court
              <input
                name="courtName"
                maxLength={200}
                defaultValue={matter.courtName ?? ""}
                placeholder="Leave empty until a court is confirmed"
                className="lot-input"
              />
            </label>
            <label>
              Court docket number
              <input
                name="docketNumber"
                maxLength={80}
                defaultValue={matter.docketNumber ?? ""}
                placeholder="Given by the court after filing"
                className="lot-input"
              />
            </label>
          </>
        )}
        {error && (
          <p role="alert" className="ad-inline-error">
            {error}
          </p>
        )}
        <div className="ad-dialog-actions">
          <button type="button" disabled={busy} onClick={onClose} className="lot-btn lot-btn-ghost at-btn">
            Cancel
          </button>
          <button type="submit" disabled={busy} className="lot-btn lot-btn-primary at-btn">
            {busy ? "Saving…" : "Save"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
