import type { AccountLevel } from "@/lib/billing/plans";
import type { LinkedClient, MatterStage, StaffDuty, UserRole } from "@/lib/domain/types";

/* ---------- Screens and their addresses ---------- */

export const ADMIN_TOOLS = [
  /** Owner only: who works here and what they can do. */
  { id: "executive", label: "Firm Accounts", group: "Executive" },
  { id: "cases", label: "All Cases", group: "Operations" },
  { id: "mine", label: "My Workspace", group: "Operations" },
  { id: "security", label: "Security Audit Log", group: "Governance" },
  { id: "telemetry", label: "Pilot Telemetry", group: "Governance" },
  { id: "purchases", label: "Purchases", group: "Revenue" },
  { id: "sales", label: "Sales Pipeline", group: "Revenue" },
  { id: "support", label: "Support", group: "Service" },
  { id: "network", label: "Attorney Network", group: "Service" },
] as const;

export type AdminTool = (typeof ADMIN_TOOLS)[number]["id"];

export type AdminRoute =
  | { view: "directory" }
  | { view: "user"; userId: string }
  | { view: "tool"; tool: AdminTool }
  /** userId is the person whose case list the case was opened from. */
  | { view: "case"; matterId: string; userId?: string }
  | { view: "new"; userId?: string };

export function parseAdminRoute(params: {
  get(name: string): string | null;
}): AdminRoute {
  const read = (name: string) => params.get(name)?.trim() || undefined;
  const userId = read("user");
  const matterId = read("matter");
  if (matterId) return { view: "case", matterId, userId };
  if (read("new")) return { view: "new", userId };
  if (userId) return { view: "user", userId };
  const tool = ADMIN_TOOLS.find((t) => t.id === read("tool"));
  return tool ? { view: "tool", tool: tool.id } : { view: "directory" };
}

export function adminHref(route: AdminRoute): string {
  const params = new URLSearchParams();
  if (route.view === "new") params.set("new", "case");
  if ("userId" in route && route.userId) params.set("user", route.userId);
  if (route.view === "case") params.set("matter", route.matterId);
  if (route.view === "tool") params.set("tool", route.tool);
  const query = params.toString();
  return query ? `/portal?${query}` : "/portal";
}

/* ---------- Users ---------- */

export const USER_ROLES: UserRole[] = ["client", "attorney", "staff", "admin"];

export const ROLE_LABEL: Record<UserRole, string> = {
  client: "Client",
  attorney: "Attorney",
  staff: "Staff",
  admin: "Admin",
};

export type AccountStatus = "active" | "inactive";

export interface DirectoryUser extends LinkedClient {
  role: UserRole;
  isActive: boolean;
  organization?: string;
  staffDuty?: StaffDuty;
  /** Clients only. Nobody else is on a level. */
  level?: AccountLevel;
}

export type UserSort = "name" | "company" | "email" | "role" | "level";
export type SortDirection = "asc" | "desc";
export const USER_SORTS: UserSort[] = ["name", "company", "email", "role", "level"];

export interface UserPage {
  users: DirectoryUser[];
  /** Whether the administrator looking may change people's roles. */
  managedByViewer?: boolean;
  total: number;
  page: number;
  pageCount: number;
}

export interface AdminUserProfile extends DirectoryUser {
  isSuperAdmin?: boolean;
  /** Whether the administrator looking may change this person's role. */
  managedByViewer?: boolean;
  avatarDataUrl?: string;
  createdAt: string;
  /** Missing when the account has never signed in. */
  lastLoginAt?: string;
  activeSessions: number;
}

/* ---------- A user's cases ---------- */

export type CaseRelationship = "owner" | "attorney" | "staff" | "viewer";
export type CaseStatus = "active" | "pending" | "closed";
export type CaseSort = "updated" | "created" | "title";

export const CASE_RELATIONSHIPS: CaseRelationship[] = [
  "owner",
  "attorney",
  "staff",
  "viewer",
];
export const CASE_SORTS: CaseSort[] = ["updated", "created", "title"];

/** Cases have no archived state, so there is nothing to offer for it. */
export const CASE_STATUS_LABEL: Record<CaseStatus, string> = {
  active: "Active",
  pending: "Pending",
  closed: "Closed",
};

export function caseStatus(stage: MatterStage): CaseStatus {
  if (stage === "accepted") return "active";
  return stage === "declined" ? "closed" : "pending";
}

export interface UserCase {
  id: string;
  title: string;
  caseNumber?: string;
  docketNumber?: string;
  courtName?: string;
  clientName: string;
  disputeType: string;
  jurisdiction: string;
  stage: MatterStage;
  createdAt: string;
  updatedAt: string;
  /** Missing on cases the user is not part of. */
  relationship?: CaseRelationship;
}

/** One case and the people on it. Nothing from inside the case. */
export interface CaseTeamRow {
  id: string;
  title: string;
  clientName: string;
  clientEmail: string;
  docketNumber?: string;
  stage: MatterStage;
  updatedAt: string;
  attorneys: Array<{ id: string; fullName: string }>;
  support?: { id: string; fullName: string };
}

export interface UserCasePage {
  cases: UserCase[];
  /** Cases matching the search and filters. */
  total: number;
  /** Every case the user is part of, whatever the search and filters. */
  associatedTotal: number;
  page: number;
  pageCount: number;
}

/** A client's viewer access makes them the client; anyone else is only looking. */
export function relationshipLabel(
  relationship: CaseRelationship,
  userRole: UserRole
): string {
  if (relationship === "viewer") return userRole === "client" ? "Client" : "View only";
  return { owner: "Owner", attorney: "Attorney", staff: "Staff" }[relationship];
}

export type AssignableAccess = Exclude<CaseRelationship, "owner">;

/** The access each kind of account can be given on a case, usual choice first. */
export const ASSIGNABLE_ACCESS: Record<UserRole, AssignableAccess[]> = {
  client: ["viewer"],
  attorney: ["attorney", "viewer"],
  staff: ["staff", "viewer"],
  admin: ["viewer", "attorney", "staff"],
};
