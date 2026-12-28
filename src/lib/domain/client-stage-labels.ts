import type { MatterStage } from "./types";

export interface ClientStageDisplay {
  label: string;
  description: string;
  badgeClass: string;
}

/** Null: nothing to tell the client while an attorney is simply reviewing. */
const CLIENT_STAGE_DISPLAY: Record<MatterStage, ClientStageDisplay | null> = {
  triage: {
    label: "Submitted for Review",
    description: "Your case details have been received and queued for review.",
    badgeClass: "bg-[var(--ja-blue)]/20 text-[var(--ja-cyan)] border-[var(--ja-line-strong)]",
  },
  uploaded_processing: {
    label: "Organizing Your Files",
    description: "We are reading and indexing your uploaded documents.",
    badgeClass: "bg-[var(--ja-blue)]/20 text-[var(--ja-cyan)] border-[var(--ja-line-strong)]",
  },
  escalated_urgent: {
    label: "Priority Review",
    description: "Flagged for priority attention due to an upcoming deadline.",
    badgeClass: "bg-[var(--ja-warn)]/20 text-[var(--ja-warn)] border-[var(--ja-warn)]/35",
  },
  conflict_review: {
    label: "Initial Review",
    description: "Your legal team is completing standard initial checks.",
    badgeClass: "bg-[var(--ja-blue)]/20 text-[var(--ja-cyan)] border-[var(--ja-line-strong)]",
  },
  attorney_review: null,
  client_clarification: {
    label: "Waiting for Your Reply",
    description: "Your legal team has follow-up questions for you to answer.",
    badgeClass: "bg-purple-500/20 text-purple-200 border-purple-400/35",
  },
  accepted: {
    label: "Active Case",
    description: "Representation is active and your case workspace is up to date.",
    badgeClass: "bg-[var(--ja-good)]/20 text-[var(--ja-good)] border-[var(--ja-good)]/35",
  },
  declined: {
    label: "Closed",
    description: "This matter was not accepted for ongoing representation.",
    badgeClass: "bg-[var(--ja-bg2)] text-[var(--ja-muted)] border-[var(--ja-line-strong)]",
  },
};

export function getClientStageDisplay(stage: MatterStage): ClientStageDisplay | null {
  return CLIENT_STAGE_DISPLAY[stage] ?? null;
}

/** Status colour for client-facing badges; matches the `.lot-chip` tones. */
export function getClientStageTone(stage: MatterStage): "ok" | "warn" | "ai" | "" {
  if (stage === "accepted") return "ok";
  if (stage === "client_clarification" || stage === "escalated_urgent") return "warn";
  if (stage === "declined") return "";
  return "ai";
}
