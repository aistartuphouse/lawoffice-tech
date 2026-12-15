import type { ConflictStatus, MatterStage, UrgencyLevel } from "@/lib/domain/types";

export interface TriageInput {
  clientName: string;
  opposingParty: string;
  opposingAliases?: string[];
  jurisdiction: string;
  disputeType: string;
  hardDeadlineDate?: string;
  hardDeadlineReason?: string;
  clientSummary: string;
}

export interface TriageAssessment {
  urgency: UrgencyLevel;
  conflictStatus: ConflictStatus;
  conflictNotes: string;
  initialStage: MatterStage;
  urgencyReasons: string[];
  daysUntilDeadline?: number;
}

// Simulated firm conflict index for prototype demonstration
const FIRM_CONFLICT_REGISTER = [
  { entity: "pacific harbor builders llc", matterRef: "2024-RE-081 (Current Real Estate Client)" },
  { entity: "vanguard freight partners", matterRef: "2025-CORP-114 (Former Corporate Client)" },
  { entity: "northstar surety & bonding", matterRef: "2025-LIT-019 (Active Panel Counsel)" },
  { entity: "harborview concrete corp", matterRef: "2024-EMP-203 (Subsidiary Conflict Check)" },
];

const URGENT_KEYWORDS = [
  "summons",
  "complaint served",
  "served with",
  "temporary restraining order",
  "tro",
  "preliminary injunction",
  "hearing",
  "court date",
  "default judgment",
  "arbitration demand",
  "notice of default",
];

function normalizeEntityName(name: string): string {
  return name
    .toLowerCase()
    .replace(/\b(inc|incorporated|llc|ltd|corp|corporation|co|company|lp|llp)\b\.?/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function evaluateTriage(
  input: TriageInput,
  now: Date = new Date()
): TriageAssessment {
  const urgencyReasons: string[] = [];
  let urgency: UrgencyLevel = "normal";
  let daysUntilDeadline: number | undefined;

  if (input.hardDeadlineDate) {
    const parsed = new Date(`${input.hardDeadlineDate}T23:59:59Z`);
    if (!Number.isNaN(parsed.getTime())) {
      const diffMs = parsed.getTime() - now.getTime();
      daysUntilDeadline = Math.ceil(diffMs / (1000 * 60 * 60 * 24));
      if (daysUntilDeadline <= 14) {
        urgency = "critical_deadline";
        urgencyReasons.push(
          daysUntilDeadline < 0
            ? `Reported deadline (${input.hardDeadlineDate}) has already passed or is overdue`
            : `Reported deadline (${input.hardDeadlineDate}) is in ${daysUntilDeadline} day(s)`
        );
      } else if (daysUntilDeadline <= 30) {
        urgency = "high";
        urgencyReasons.push(
          `Upcoming deadline (${input.hardDeadlineDate}) is ${daysUntilDeadline} days away`
        );
      }
    }
  }

  const combinedText = `${input.hardDeadlineReason || ""} ${input.clientSummary}`.toLowerCase();
  for (const kw of URGENT_KEYWORDS) {
    if (combinedText.includes(kw)) {
      if (urgency === "normal") urgency = "high";
      if (
        (kw === "summons" || kw === "complaint served" || kw === "tro" || kw === "default judgment") &&
        daysUntilDeadline !== undefined &&
        daysUntilDeadline <= 21
      ) {
        urgency = "critical_deadline";
      }
      urgencyReasons.push(`Urgent procedural trigger detected: "${kw}"`);
      break;
    }
  }

  const candidateNames = [
    input.opposingParty,
    ...(input.opposingAliases || []),
  ]
    .map((n) => n.trim())
    .filter(Boolean);

  const matchedConflicts: string[] = [];
  for (const raw of candidateNames) {
    const norm = normalizeEntityName(raw);
    if (!norm || norm.length < 3) continue;
    for (const reg of FIRM_CONFLICT_REGISTER) {
      const regNorm = normalizeEntityName(reg.entity);
      if (norm === regNorm || norm.includes(regNorm) || regNorm.includes(norm)) {
        matchedConflicts.push(`"${raw}" matched ${reg.entity} (${reg.matterRef})`);
      }
    }
  }

  const conflictStatus: ConflictStatus =
    matchedConflicts.length > 0 ? "potential_conflict" : "clear";
  const conflictNotes =
    matchedConflicts.length > 0
      ? `Mandatory attorney conflict review required: ${matchedConflicts.join("; ")}`
      : `No adverse matches found against firm conflict register for ${candidateNames.join(", ") || "opposing party"}.`;

  let initialStage: MatterStage = "triage";
  if (urgency === "critical_deadline") {
    initialStage = "escalated_urgent";
  } else if (conflictStatus === "potential_conflict") {
    initialStage = "conflict_review";
  }

  return {
    urgency,
    conflictStatus,
    conflictNotes,
    initialStage,
    urgencyReasons,
    daysUntilDeadline,
  };
}
