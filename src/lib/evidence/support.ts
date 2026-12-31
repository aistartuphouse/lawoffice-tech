import type { ContradictionFlag, ExtractedFact } from "@/lib/domain/types";

/** What a statement on the case rests on. Shown wherever the statement is. */
export type Support = "verified" | "statement" | "conflict" | "inference" | "unknown";

export const SUPPORT_WORDS: Record<Support, string> = {
  verified: "in the documents",
  statement: "said by the client, no document yet",
  conflict: "the sources disagree",
  inference: "inferred, not confirmed",
  unknown: "no source found",
};

export function factSupport(f: ExtractedFact, contradictions: ContradictionFlag[] = []): Support {
  if (f.verificationStatus === "attorney_approved") return "verified";
  if (contradictions.some((c) => !c.resolved && c.severity !== "info" && c.relatedFactIds.includes(f.id))) {
    return "conflict";
  }
  if (f.sourceType === "client_narrative") return "statement";
  if (!f.anchor || f.anchor.matchConfidence === "none") return f.sourceType === "ai_inference" ? "inference" : "unknown";
  return f.verificationStatus === "verified_quote" ? "verified" : "inference";
}
