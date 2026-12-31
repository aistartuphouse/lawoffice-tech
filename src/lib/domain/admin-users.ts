import {
  ASSIGNABLE_ACCESS,
  type AccountStatus,
  type AdminUserProfile,
  type AssignableAccess,
  type CaseRelationship,
  type CaseSort,
  type CaseStatus,
  type DirectoryUser,
  type SortDirection,
  type UserSort,
  type UserCasePage,
  type UserPage,
} from "@/lib/admin/directory";
import { LEGACY_PLANS, PLANS, accountLevel, asLevel } from "@/lib/billing/plans";
import { getDb } from "./db";
import { isDeskStaff } from "@/lib/auth/duties";
import type { MatterStage, SecurityAuditLog, StaffDuty, UserRole } from "./types";

/*
 * Queries behind the administrator's User Directory. Callers must have checked
 * that the signed-in user is an administrator.
 */

const MAX_PAGE_SIZE = 50;

/** Every word must appear in at least one of the columns, whatever its case. */
function searchClause(search: string, columns: string[]) {
  const words = search.toLowerCase().split(/\s+/).filter(Boolean).slice(0, 8);
  const params: string[] = [];
  const sql = words.map((word) => {
    const pattern = `%${word.replace(/[!%_]/g, "!$&")}%`;
    return `(${columns
      .map((column) => {
        params.push(pattern);
        return `LOWER(${column}) LIKE ? ESCAPE '!'`;
      })
      .join(" OR ")})`;
  });
  return { sql, params };
}

function pageWindow(total: number, requestedPage: number, requestedSize: number) {
  const size = Math.min(Math.max(1, requestedSize), MAX_PAGE_SIZE);
  const pageCount = Math.max(1, Math.ceil(total / size));
  const page = Math.min(Math.max(1, requestedPage), pageCount);
  return { page, pageCount, size, offset: (page - 1) * size };
}

/* ---------- Users ---------- */

function mapDirectoryUser(r: Record<string, unknown>): DirectoryUser {
  return {
    id: String(r.id),
    fullName: String(r.full_name),
    email: String(r.email),
    role: String(r.role) as UserRole,
    isActive: Number(r.is_active) === 1,
    organization: r.organization ? String(r.organization) : undefined,
    staffDuty: r.role === "staff" && r.staff_duty ? (String(r.staff_duty) as StaffDuty) : undefined,
    // Only the directory asks for it.
    level:
      r.role === "client" && "given_level" in r
        ? accountLevel(
            r.plan_status ? { planId: String(r.plan_id), status: String(r.plan_status) } : null,
            asLevel(Number(r.given_level))
          )
        : undefined,
  };
}

/** Accounts an owner removed keep their name on past work and nothing else. */
const NOT_REMOVED = "email NOT LIKE '%@removed.invalid'";

const USER_SORT_SQL: Record<UserSort, string> = {
  name: "LOWER(full_name)",
  company: "LOWER(organization)",
  email: "LOWER(email)",
  role: "role",
  level: `COALESCE(given_level, CASE WHEN s.status IN ('active', 'trialing', 'past_due') THEN CASE s.plan_id ${[
    ...PLANS,
    ...LEGACY_PLANS,
  ]
    .map((p) => `WHEN '${p.id}' THEN ${p.level}`)
    .join(" ")} END END, 1)`,
};

export async function listDirectoryUsers(options: {
  sort?: UserSort;
  direction?: SortDirection;
  search?: string;
  role?: UserRole;
  status?: AccountStatus;
  page: number;
  pageSize: number;
}): Promise<UserPage> {
  const db = await getDb();
  const { sql: where, params } = searchClause(options.search ?? "", [
    "full_name",
    "email",
    "COALESCE(organization, '')",
  ]);
  where.push(NOT_REMOVED);
  const values: Array<string | number> = [...params];
  if (options.role) {
    where.push("role = ?");
    values.push(options.role);
  }
  if (options.status) {
    where.push("is_active = ?");
    values.push(options.status === "active" ? 1 : 0);
  }
  const from = `FROM users LEFT JOIN subscriptions s ON s.user_id = users.id${where.length ? ` WHERE ${where.join(" AND ")}` : ""}`;
  const count = await db.get(`SELECT COUNT(*) AS n ${from}`, ...values);
  const total = Number(count?.n ?? 0);
  const { page, pageCount, size, offset } = pageWindow(
    total,
    options.page,
    options.pageSize
  );
  const rows = await db.all(
    `SELECT id, full_name, email, role, is_active, organization, staff_duty, given_level,
            s.plan_id, s.status AS plan_status ${from}
     ORDER BY ${
       // People without a company go last whichever way it is sorted.
       options.sort === "company"
         ? "CASE WHEN COALESCE(organization, '') = '' THEN 1 ELSE 0 END, "
         : // So do people who aren't on a level.
           options.sort === "level"
           ? "CASE WHEN role = 'client' THEN 0 ELSE 1 END, "
           : ""
     }${USER_SORT_SQL[options.sort ?? "name"]} ${options.direction === "desc" ? "DESC" : "ASC"},
       LOWER(full_name) ASC, email ASC, id ASC
     LIMIT ? OFFSET ?`,
    ...values,
    size,
    offset
  );
  return { users: rows.map(mapDirectoryUser), total, page, pageCount };
}

export async function getAdminUserProfile(
  userId: string
): Promise<AdminUserProfile | null> {
  const db = await getDb();
  // Registering signs people in without setting last_login_at, so the sessions
  // are checked too. They are never deleted: no login anywhere means never.
  const row = await db.get(
    `SELECT u.id, u.full_name, u.email, u.role, u.is_active, u.organization,
            u.is_super_admin, u.staff_duty, u.avatar_data_url, u.created_at, u.last_login_at,
            (SELECT MAX(s.created_at) FROM sessions s WHERE s.user_id = u.id)
              AS last_session_at,
            (SELECT COUNT(*) FROM sessions s
             WHERE s.user_id = u.id AND s.revoked_at IS NULL AND s.expires_at > ?)
              AS active_sessions
     FROM users u WHERE u.id = ? LIMIT 1`,
    new Date().toISOString(),
    userId
  );
  if (!row) return null;
  const logins = [row.last_login_at, row.last_session_at]
    .filter(Boolean)
    .map(String)
    .sort();
  return {
    ...mapDirectoryUser(row),
    isSuperAdmin: String(row.role) === "admin" && Boolean(Number(row.is_super_admin)),
    avatarDataUrl: row.avatar_data_url ? String(row.avatar_data_url) : undefined,
    createdAt: String(row.created_at),
    lastLoginAt: logins.at(-1),
    activeSessions: Number(row.active_sessions ?? 0),
  };
}

export interface FirmAccount extends DirectoryUser {
  isSuperAdmin: boolean;
  /** Cases that would be left without an owner. */
  ownedCases: number;
}

/** Everyone who works here, for the owner. */
export async function listFirmAccounts(): Promise<FirmAccount[]> {
  const db = await getDb();
  const rows = await db.all(
    `SELECT u.id, u.full_name, u.email, u.role, u.is_active, u.organization, u.staff_duty, u.is_super_admin,
            (SELECT COUNT(*) FROM matters m WHERE m.owner_user_id = u.id) AS owned
     FROM users u WHERE u.role <> 'client' AND ${NOT_REMOVED} ORDER BY u.role, LOWER(u.full_name)`
  );
  return rows.map((r) => ({
    ...mapDirectoryUser(r),
    isSuperAdmin: String(r.role) === "admin" && Boolean(Number(r.is_super_admin)),
    ownedCases: Number(r.owned ?? 0),
  }));
}

/**
 * Removes a firm account for good. Their name stays on what they did, so the
 * record of a case never loses who approved or changed something.
 */
export async function removeFirmAccount(userId: string): Promise<void> {
  const db = await getDb();
  await db.batch([
    { sql: "DELETE FROM sessions WHERE user_id = ?", args: [userId] },
    { sql: "DELETE FROM oauth_accounts WHERE user_id = ?", args: [userId] },
    { sql: "DELETE FROM password_resets WHERE user_id = ?", args: [userId] },
    { sql: "DELETE FROM matter_access WHERE user_id = ?", args: [userId] },
    { sql: "UPDATE matters SET support_user_id = NULL WHERE support_user_id = ?", args: [userId] },
    {
      sql: `UPDATE users SET is_active = 0, is_super_admin = 0, role = 'staff', staff_duty = NULL, password_hash = '',
              password_algo = 'removed', email = ?, phone = NULL, address = NULL, avatar_data_url = NULL, preferences_json = NULL
            WHERE id = ?`,
      args: [`${userId}@removed.invalid`, userId],
    },
  ]);
}

/** Takes someone off every case, when their new duty doesn't include cases. */
export async function clearCaseAccess(userId: string): Promise<number> {
  const db = await getDb();
  return (await db.run("DELETE FROM matter_access WHERE user_id = ?", userId)).changes;
}

/** What this account did, newest first. */
export async function listUserSecurityEvents(
  userId: string,
  limit = 30
): Promise<SecurityAuditLog[]> {
  const db = await getDb();
  const rows = await db.all(
    `SELECT id, user_id, event_type, target_matter_id, detail, created_at
     FROM security_audit_logs WHERE user_id = ?
     ORDER BY created_at DESC LIMIT ?`,
    userId,
    limit
  );
  return rows.map((r) => ({
    id: String(r.id),
    userId: String(r.user_id),
    eventType: String(r.event_type),
    targetMatterId: r.target_matter_id ? String(r.target_matter_id) : undefined,
    detail: String(r.detail),
    createdAt: String(r.created_at),
  }));
}

/* ---------- Cases ---------- */

/**
 * Every case, with how one user is connected to it (null if they aren't). A
 * user has at most one access row per case, so no case can appear twice. An
 * administrator's oversight of all cases is deliberately not a connection.
 */
const CASES_FOR_USER = `(
  SELECT m.id, m.title, m.case_number, m.docket_number, m.court_name, m.client_name, m.dispute_type, m.jurisdiction, m.stage,
         m.created_at, m.updated_at,
         CASE WHEN m.owner_user_id = ? THEN 'owner' ELSE a.access_role END
           AS relationship
  FROM matters m
  LEFT JOIN matter_access a ON a.matter_id = m.id AND a.user_id = ?
) c`;

const STATUS_SQL: Record<CaseStatus, string> = {
  active: "c.stage = 'accepted'",
  pending: "c.stage NOT IN ('accepted', 'declined')",
  closed: "c.stage = 'declined'",
};

const SORT_SQL: Record<CaseSort, string> = {
  updated: "c.updated_at DESC, c.id ASC",
  created: "c.created_at DESC, c.id ASC",
  title: "LOWER(c.title) ASC, c.id ASC",
};

export async function listUserCases(
  userId: string,
  options: {
    search?: string;
    status?: CaseStatus;
    /** "none" lists the cases this user could still be added to. */
    relationship?: CaseRelationship | "none";
    sort?: CaseSort;
    page: number;
    pageSize: number;
  }
): Promise<UserCasePage> {
  const db = await getDb();
  const { sql: where, params } = searchClause(options.search ?? "", [
    "c.title",
    "c.client_name",
    "c.dispute_type",
    "c.jurisdiction",
    "c.id",
    "COALESCE(c.case_number, '')",
    "COALESCE(c.docket_number, '')",
    // The short case number on screen leaves out the id's punctuation.
    "REPLACE(REPLACE(c.id, '-', ''), '_', '')",
  ]);
  const values: Array<string | number> = [userId, userId, ...params];
  if (options.status) where.push(STATUS_SQL[options.status]);
  if (options.relationship === "none") {
    where.push("c.relationship IS NULL");
  } else if (options.relationship) {
    where.push("c.relationship = ?");
    values.push(options.relationship);
  } else {
    where.push("c.relationship IS NOT NULL");
  }
  const from = `FROM ${CASES_FOR_USER} WHERE ${where.join(" AND ")}`;

  const [count, associated] = await Promise.all([
    db.get(`SELECT COUNT(*) AS n ${from}`, ...values),
    db.get(
      `SELECT COUNT(*) AS n FROM ${CASES_FOR_USER} WHERE c.relationship IS NOT NULL`,
      userId,
      userId
    ),
  ]);
  const total = Number(count?.n ?? 0);
  const { page, pageCount, size, offset } = pageWindow(
    total,
    options.page,
    options.pageSize
  );
  const rows = await db.all(
    `SELECT c.* ${from} ORDER BY ${SORT_SQL[options.sort ?? "updated"]}
     LIMIT ? OFFSET ?`,
    ...values,
    size,
    offset
  );
  return {
    cases: rows.map((r) => ({
      id: String(r.id),
      title: String(r.title),
      caseNumber: r.case_number ? String(r.case_number) : undefined,
      docketNumber: r.docket_number ? String(r.docket_number) : undefined,
      courtName: r.court_name ? String(r.court_name) : undefined,
      clientName: String(r.client_name),
      disputeType: String(r.dispute_type),
      jurisdiction: String(r.jurisdiction),
      stage: String(r.stage) as MatterStage,
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
      relationship: r.relationship
        ? (String(r.relationship) as CaseRelationship)
        : undefined,
    })),
    total,
    associatedTotal: Number(associated?.n ?? 0),
    page,
    pageCount,
  };
}

/* ---------- People added while starting a case ---------- */

export interface CaseParticipant {
  user: DirectoryUser;
  accessRole: AssignableAccess;
}

/**
 * Checks the people an administrator chose for a new case before anything is
 * saved. Returns a message for the administrator if one of them can't be added.
 */
export async function resolveCaseParticipants(
  raw: unknown,
  adminId: string
): Promise<{ participants: CaseParticipant[] } | { error: string }> {
  if (raw === undefined || raw === null) return { participants: [] };
  if (!Array.isArray(raw) || raw.length > 20) {
    return { error: "Choose up to 20 people for this case." };
  }
  const db = await getDb();
  const byId = new Map<string, CaseParticipant>();
  for (const entry of raw as Array<Record<string, unknown> | null>) {
    const userId = typeof entry?.userId === "string" ? entry.userId.trim() : "";
    // Whoever starts the case already owns it.
    if (userId && userId === adminId) continue;
    const row = userId
      ? await db.get(
          "SELECT id, full_name, email, role, is_active, staff_duty FROM users WHERE id = ? LIMIT 1",
          userId
        )
      : null;
    if (!row) return { error: "One of the people you chose no longer has an account." };
    const user = mapDirectoryUser(row);
    if (!user.isActive) {
      return { error: `${user.fullName}'s account is deactivated. Remove them or reactivate it first.` };
    }
    if (isDeskStaff(user)) return { error: `${user.fullName} works at the help or billing desk, so they can't be added to a case.` };
    const accessRole = ASSIGNABLE_ACCESS[user.role].find(
      (access) => access === entry?.accessRole
    );
    if (!accessRole) {
      return { error: `Choose a valid access level for ${user.fullName}.` };
    }
    byId.set(user.id, { user, accessRole });
  }
  return { participants: [...byId.values()] };
}
