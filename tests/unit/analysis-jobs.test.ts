import { beforeEach, describe, expect, it } from "vitest";
import {
  enqueueMatterAnalysis,
  getMatterAnalysisStatus,
} from "@/lib/domain/analysis-jobs";

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => (resolve = r));
  return { promise, resolve };
}

beforeEach(() => {
  delete (globalThis as { __jaAnalysisJobs?: unknown }).__jaAnalysisJobs;
});

describe("analysis job registry", () => {
  it("reports a run as in progress with its latest phase, then clears it", async () => {
    const gate = deferred();
    const done = enqueueMatterAnalysis("m1", async (setPhase) => {
      setPhase("Scanning document 1 of 2: a.pdf");
      await gate.promise;
    });
    await Promise.resolve();
    await Promise.resolve();
    expect(getMatterAnalysisStatus("m1")).toMatchObject({
      running: true,
      phase: "Scanning document 1 of 2: a.pdf",
      queuedRuns: 0,
    });
    expect(getMatterAnalysisStatus("other")).toBeUndefined();

    gate.resolve();
    await done;
    expect(getMatterAnalysisStatus("m1")).toBeUndefined();
  });

  it("runs jobs for the same matter one after another, never overlapping", async () => {
    const order: string[] = [];
    const gate = deferred();
    const first = enqueueMatterAnalysis("m1", async () => {
      order.push("first:start");
      await gate.promise;
      order.push("first:end");
    });
    const second = enqueueMatterAnalysis("m1", async () => {
      order.push("second:start");
    });
    await Promise.resolve();
    expect(getMatterAnalysisStatus("m1")?.queuedRuns).toBe(1);

    gate.resolve();
    await Promise.all([first, second]);
    expect(order).toEqual(["first:start", "first:end", "second:start"]);
    expect(getMatterAnalysisStatus("m1")).toBeUndefined();
  });

  it("keeps going after a failed run and never rejects", async () => {
    const failed = enqueueMatterAnalysis("m1", async () => {
      throw new Error("boom");
    });
    let ran = false;
    const next = enqueueMatterAnalysis("m1", async () => {
      ran = true;
    });
    await expect(failed).resolves.toBeUndefined();
    await next;
    expect(ran).toBe(true);
  });

  it("emits needsContinuation when a slice pauses early on a time budget", async () => {
    const observed: Array<{ needsContinuation?: boolean; phase: string } | null> = [];
    await enqueueMatterAnalysis(
      "m1",
      async () => ({
        needsContinuation: true,
        continuationPhase: "Scanned 2 documents; continuing...",
      }),
      (status) => {
        observed.push(status ? { needsContinuation: status.needsContinuation, phase: status.phase } : null);
      }
    );
    expect(observed[observed.length - 1]).toEqual({
      needsContinuation: true,
      phase: "Scanned 2 documents; continuing...",
    });
    expect(getMatterAnalysisStatus("m1")).toBeUndefined();
  });
});
