import { describe, expect, it } from "vitest";
import {
  scrubAuditEvent,
  scrubDocumentNote,
  scrubRiskFlag,
} from "@/lib/domain/legacy-text";
import type { AuditEvent, ContradictionFlag } from "@/lib/domain/types";

const INTERNAL = /\.env|API_KEY|gemini|openai|anthropic|https?:\/\/|\b429\b/i;

describe("legacy user-visible text cleanup", () => {
  it("replaces raw scan errors and config hints in document notes", () => {
    const raw =
      "AI document scan failed (429 You have no credits remaining. Add credits to continue using the API at https://platform.openai.com/settings/organization/billing/.).";
    const out = scrubDocumentNote(raw)!;
    expect(out).not.toMatch(INTERNAL);
    expect(out).toContain("Re-Run AI");
    expect(
      scrubDocumentNote(
        "Original archived and working copy prepared; awaiting AI document scan and analysis."
      )
    ).toBe("Pending");
  });

  it("removes provider names but keeps page details", () => {
    expect(scrubDocumentNote("AI (gemini) scanned & extracted all 4 page(s).")).toBe(
      "Scanned & read all 4 page(s)."
    );
    expect(
      scrubDocumentNote("AI (openai) scanned 3 of 5 page(s); unreadable on p. 4-5.")
    ).toBe("Read 3 of 5 page(s); unreadable on p. 4-5.");
    expect(
      scrubDocumentNote('Exact byte-for-byte duplicate of "a.pdf" (SHA-256 0123abcdef)')
    ).toBe('Exact duplicate of "a.pdf".');
  });

  it("leaves already-clean notes alone", () => {
    expect(scrubDocumentNote("Scanned & read all 2 page(s).")).toBe(
      "Scanned & read all 2 page(s)."
    );
    expect(scrubDocumentNote(undefined)).toBeUndefined();
  });

  it("rewrites old risk flags that named the provider or .env", () => {
    const base: ContradictionFlag = {
      id: "c1",
      matterId: "m1",
      severity: "critical",
      title: "AI Analysis Failed (gemini)",
      description: "The AI model could not complete analysis: 503 UNAVAILABLE.",
      relatedFactIds: [],
      resolved: false,
    };
    const out = scrubRiskFlag(base);
    expect(out.title).toBe("AI Analysis Failed");
    expect(out.description).not.toMatch(INTERNAL);

    const env = scrubRiskFlag({
      ...base,
      title: "AI Model Not Configured in .env",
      description: "no AI provider key (GEMINI_API_KEY...) is configured in .env",
    });
    expect(env.title).toBe("AI Analysis Pending");
    expect(env.description).not.toMatch(INTERNAL);

    const real = { ...base, title: "Cure notice sent late", description: "Notice was 3 days late." };
    expect(scrubRiskFlag(real)).toBe(real);
  });

  it("cleans old audit entries without touching normal ones", () => {
    const ev = (action: string, detail: string): AuditEvent => ({
      id: "e",
      matterId: "m1",
      actor: "ai_pipeline",
      action,
      detail,
      createdAt: "2026-12-02T00:00:00Z",
    });
    const failed = scrubAuditEvent(ev("AI_ANALYSIS_FAILED", "429 RESOURCE_EXHAUSTED from gemini"));
    expect(failed.detail).not.toMatch(INTERNAL);

    const required = scrubAuditEvent(
      ev("AI_PROVIDER_REQUIRED", "awaiting AI provider configuration in .env")
    );
    expect(required.action).toBe("AI_ANALYSIS_PENDING");
    expect(required.detail).not.toMatch(INTERNAL);

    const done = scrubAuditEvent(
      ev(
        "AI_SCAN_AND_ANALYSIS_COMPLETE",
        "AI model (gemini) scanned working copies across 3 document(s) and extracted 5 fact(s)."
      )
    );
    expect(done.detail).toBe("AI scanned 3 document(s) and extracted 5 fact(s).");

    expect(
      scrubAuditEvent(
        ev(
          "FILES_UPLOADED",
          "Archived 3 immutable original file(s) (SHA-256) and prepared isolated working copies for AI scanning."
        )
      ).detail
    ).toBe("Uploaded 3 file(s); originals preserved unchanged.");

    const normal = ev("FACT_APPROVED", "Attorney approved fact.");
    expect(scrubAuditEvent(normal)).toBe(normal);
  });
});
