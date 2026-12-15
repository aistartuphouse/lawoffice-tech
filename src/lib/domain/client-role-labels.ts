import type { ClientRole, ClientRoleAssessment } from "./types";

export const CLIENT_ROLE_LABELS: Record<ClientRole, string> = {
  plaintiff: "Plaintiff / Claimant",
  defendant: "Defendant / Respondent",
  undetermined: "Not determined",
};

export const CLIENT_ROLE_SOURCE_LABELS: Record<ClientRoleAssessment["source"], string> = {
  ai: "AI",
  rules: "Built-in rules",
  user: "Set manually",
};

export function isClientRole(v: unknown): v is ClientRole {
  return v === "plaintiff" || v === "defendant" || v === "undetermined";
}
