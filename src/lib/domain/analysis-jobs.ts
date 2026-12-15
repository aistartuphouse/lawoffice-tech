/**
 * In-memory registry of background AI analysis runs, one queue per matter.
 *
 * Runs for the same matter execute one after another (never overlapping), so
 * adding files while a scan is in progress queues a follow-up run instead of
 * racing the current one. State lives on globalThis so Next.js hot reloads
 * keep a single registry, and callers can also mirror transitions to the DB
 * via `onStateChange` so other serverless instances see live status.
 */

export interface AnalysisJobStatus {
  running: true;
  phase: string;
  startedAt: string;
  queuedRuns: number;
  needsContinuation?: boolean;
  stalled?: boolean;
  stallRetries?: number;
}

export interface AnalysisRunOutcome {
  needsContinuation?: boolean;
  continuationPhase?: string;
}

interface MatterJobState {
  phase: string;
  startedAt: string;
  pending: number;
  tail: Promise<void>;
}

const globalForJobs = globalThis as unknown as {
  __jaAnalysisJobs?: Map<string, MatterJobState>;
};

function jobs(): Map<string, MatterJobState> {
  if (!globalForJobs.__jaAnalysisJobs) {
    globalForJobs.__jaAnalysisJobs = new Map();
  }
  return globalForJobs.__jaAnalysisJobs;
}

export type SetAnalysisPhase = (phase: string) => void;
export type AnalysisStateObserver = (
  status: AnalysisJobStatus | null
) => void | Promise<void>;

function toStatus(
  s: MatterJobState,
  needsContinuation?: boolean
): AnalysisJobStatus {
  return {
    running: true,
    phase: s.phase,
    startedAt: s.startedAt,
    queuedRuns: Math.max(0, s.pending - 1),
    ...(needsContinuation ? { needsContinuation: true } : {}),
  };
}

async function notifyObserver(
  observer: AnalysisStateObserver | undefined,
  status: AnalysisJobStatus | null
) {
  if (!observer) return;
  try {
    await observer(status);
  } catch (err) {
    console.error("[analysis-jobs] State observer failed:", err);
  }
}

/**
 * Queue an analysis run for a matter. Returns a promise that settles when
 * this run finishes; it never rejects (errors are the caller's `run` to handle).
 */
export function enqueueMatterAnalysis(
  matterId: string,
  run: (
    setPhase: SetAnalysisPhase
  ) => Promise<AnalysisRunOutcome | void | unknown>,
  onStateChange?: AnalysisStateObserver
): Promise<void> {
  const map = jobs();
  let state = map.get(matterId);
  if (!state) {
    state = {
      phase: "Queued for AI analysis",
      startedAt: new Date().toISOString(),
      pending: 0,
      tail: Promise.resolve(),
    };
    map.set(matterId, state);
  }
  const s = state;
  s.pending++;
  const initialNotify = notifyObserver(onStateChange, toStatus(s));

  const task = s.tail.then(async () => {
    await initialNotify;
    s.phase = "Starting AI analysis";
    let pendingPhaseSync: Promise<void> = notifyObserver(
      onStateChange,
      toStatus(s)
    );
    let outcome: AnalysisRunOutcome | undefined;
    try {
      const res = await run((phase) => {
        s.phase = phase;
        pendingPhaseSync = pendingPhaseSync.then(() =>
          notifyObserver(onStateChange, toStatus(s))
        );
      });
      if (res && typeof res === "object" && "needsContinuation" in res) {
        outcome = res as AnalysisRunOutcome;
      }
    } catch (err) {
      console.error(`[analysis-jobs] Run for matter ${matterId} failed:`, err);
    } finally {
      await pendingPhaseSync;
      s.pending--;
      if (s.pending === 0 && map.get(matterId) === s) {
        map.delete(matterId);
        if (outcome?.needsContinuation) {
          if (outcome.continuationPhase) {
            s.phase = outcome.continuationPhase;
          }
          await notifyObserver(onStateChange, toStatus(s, true));
        } else {
          await notifyObserver(onStateChange, null);
        }
      } else {
        await notifyObserver(onStateChange, toStatus(s));
      }
    }
  });
  s.tail = task;
  return task;
}

export function getMatterAnalysisStatus(
  matterId: string
): AnalysisJobStatus | undefined {
  const s = jobs().get(matterId);
  if (!s) return undefined;
  return toStatus(s);
}
