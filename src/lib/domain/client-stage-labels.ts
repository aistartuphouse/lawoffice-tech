import type { MatterStage } from "./types";

export interface ClientStageDisplay {
  label: string;
  description: string;
  badgeClass: string;
}

const CLIENT_STAGE_DISPLAY: Record<MatterStage, ClientStageDisplay> = {
  triage: {
    label: "Submitted for Review",
    description: "Your case details have been received and queued for review.",
    badgeClass: "bg-sky-500/20 text-[#00A8FF] border-sky-400/35",
  },
  uploaded_processing: {
    label: "Organizing Your Files",
    description: "We are reading and indexing your uploaded documents.",
    badgeClass: "bg-sky-500/20 text-[#00A8FF] border-sky-400/35",
  },
  escalated_urgent: {
    label: "Priority Review",
    description: "Flagged for priority attention due to an upcoming deadline.",
    badgeClass: "bg-amber-500/20 text-amber-200 border-amber-400/35",
  },
  conflict_review: {
    label: "Initial Review",
    description: "Your legal team is completing standard initial checks.",
    badgeClass: "bg-sky-500/20 text-[#00A8FF] border-sky-400/35",
  },
  attorney_review: {
    label: "With Legal Team",
    description: "An attorney is reviewing your records and prepared timeline.",
    badgeClass: "bg-sky-500/20 text-[#00A8FF] border-sky-400/35",
  },
  client_clarification: {
    label: "Waiting for Your Reply",
    description: "Your legal team has follow-up questions for you to answer.",
    badgeClass: "bg-purple-500/20 text-purple-200 border-purple-400/35",
  },
  accepted: {
    label: "Active Case",
    description: "Representation is active and your case workspace is up to date.",
    badgeClass: "bg-emerald-500/20 text-emerald-300 border-emerald-500/35",
  },
  declined: {
    label: "Closed",
    description: "This matter was not accepted for ongoing representation.",
    badgeClass: "bg-slate-600/30 text-slate-300 border-slate-500/35",
  },
};

export function getClientStageDisplay(stage: MatterStage): ClientStageDisplay {
  return (
    CLIENT_STAGE_DISPLAY[stage] ?? {
      label: stage.replace(/_/g, " "),
      description: "Case status update.",
      badgeClass: "bg-sky-500/20 text-[#00A8FF] border-sky-400/35",
    }
  );
}

/** Status colour for client-facing badges; matches the `.lot-chip` tones. */
export function getClientStageTone(stage: MatterStage): "ok" | "warn" | "ai" | "" {
  if (stage === "accepted") return "ok";
  if (stage === "client_clarification" || stage === "escalated_urgent") return "warn";
  if (stage === "declined") return "";
  return "ai";
}
