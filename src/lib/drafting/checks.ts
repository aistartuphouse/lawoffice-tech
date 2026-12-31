import type { LegalDraft, LegalDraftSection, MatterWorkspace } from "@/lib/domain/types";
import { findUnsupported, markUnsupported, prepareMaterial, type Material } from "@/lib/evidence/claims";
import { caseText } from "@/lib/evidence/record";

/** The record a draft may draw on: the case, plus the details typed in for the document. */
export function draftMaterial(ws: MatterWorkspace, metadata: object = {}, instructions = ""): Material {
  return prepareMaterial(
    caseText(ws),
    ...Object.values(metadata).filter((v): v is string => typeof v === "string"),
    instructions
  );
}

/** A generated draft keeps its sentences. Whatever the record doesn't show becomes a marked gap. */
export const markSections = (sections: LegalDraftSection[], material: Material): LegalDraftSection[] =>
  sections.map((s) => ({ ...s, body: markUnsupported(s.body, material) }));

export interface DraftProblem {
  section: string;
  kind: string;
  text: string;
}

const KIND: Record<string, string> = {
  date: "Date",
  title: "Document",
  quote: "Quotation",
  amount: "Amount",
  docket: "Case number",
};

/** What a reviewer has to settle: statements without a source, and gaps still marked. */
export function draftProblems(draft: Pick<LegalDraft, "sections" | "metadata">, ws: MatterWorkspace): DraftProblem[] {
  const material = draftMaterial(ws, draft.metadata, draft.metadata.customInstructions);
  return draft.sections.flatMap((s) => [
    ...findUnsupported(s.body, material, { titles: "named" }).map((c) => ({
      section: s.heading,
      kind: KIND[c.kind],
      text: c.text,
    })),
    ...[...s.body.matchAll(/\[(?:date|document title|quotation|amount|case number|authority) to be verified\]/g)].map((m) => ({
      section: s.heading,
      kind: "Gap",
      text: m[0],
    })),
  ]);
}
