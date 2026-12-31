"use client";

import { useEffect, useRef } from "react";
import type { MatterWorkspace, TimelineEntry } from "@/lib/domain/types";

/**
 * Keeps an open case current while its files are being read, and nudges the
 * server when a long run needs another turn.
 */
export function useAnalysisSync(
  workspace: MatterWorkspace,
  onUpdate: (ws: MatterWorkspace) => void
) {
  const id = workspace.matter.id;
  const job = workspace.analysisJob;
  const running = Boolean(job?.running);
  const onUpdateRef = useRef(onUpdate);
  onUpdateRef.current = onUpdate;
  /** An answer requested before the person's last change is out of date. */
  const lastActionAt = useRef(0);
  const continuing = useRef(false);

  useEffect(() => {
    if (!running) {
      continuing.current = false;
      return;
    }
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const maybeContinue = (next?: { needsContinuation?: boolean; stalled?: boolean }) => {
      if (!next?.needsContinuation || continuing.current || cancelled) return;
      continuing.current = true;
      void fetch(`/api/matters/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ continueAnalysis: true, isStallRecovery: Boolean(next.stalled) }),
      })
        .catch(() => {})
        .finally(() => {
          continuing.current = false;
        });
    };
    maybeContinue(job);

    const poll = async () => {
      const startedAt = Date.now();
      try {
        const res = await fetch(`/api/matters/${id}`, { cache: "no-store" });
        if ([401, 403, 404].includes(res.status)) return;
        if (res.ok) {
          const data = (await res.json()) as { workspace?: MatterWorkspace };
          if (!cancelled && data.workspace && lastActionAt.current <= startedAt) {
            onUpdateRef.current(data.workspace);
            maybeContinue(data.workspace.analysisJob);
          }
        }
      } catch {
        // The next poll tries again.
      }
      if (!cancelled) timer = setTimeout(poll, 2000);
    };
    timer = setTimeout(poll, 2000);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, running, job?.needsContinuation]);

  return {
    running,
    /** Shows the result of something the person just did. */
    apply: (ws: MatterWorkspace) => {
      lastActionAt.current = Date.now();
      onUpdateRef.current(ws);
    },
  };
}

/** Sends a change to a case. Resolves to the updated case, or what to tell the person. */
export async function sendCaseChange(
  url: string,
  method: "POST" | "PATCH" | "DELETE",
  body: unknown,
  failure: string
): Promise<{ workspace?: MatterWorkspace; error?: string; entry?: TimelineEntry }> {
  try {
    const res = await fetch(url, {
      method,
      headers: { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const data = (await res.json().catch(() => ({}))) as {
      workspace?: MatterWorkspace;
      error?: string;
      entry?: TimelineEntry;
    };
    if (res.ok) return { workspace: data.workspace };
    if (res.status >= 500) return { error: failure };
    // What an edit ran into, when someone else got there first.
    return { error: data.error || failure, entry: data.entry };
  } catch {
    return { error: `${failure.replace(/ Please try again\.$/, "")} Check your connection and try again.` };
  }
}
