import type { CaseTeamRow } from "@/lib/admin/directory";
import { getDb } from "./db";
import type { MatterStage } from "./types";

/*
 * Who is on each case, for assigning people. Nothing from inside a case is read
 * here. Callers check who may see the list.
 */

/** Every case, or only those one support person looks after. */
export async function listCaseTeams(supportUserId?: string): Promise<CaseTeamRow[]> {
  const db = await getDb();
  const [cases, attorneys] = await Promise.all([
    db.all(
      `SELECT m.id, m.title, m.client_name, m.client_email, m.docket_number, m.stage, m.updated_at,
              s.id AS support_id, s.full_name AS support_name
       FROM matters m LEFT JOIN users s ON s.id = m.support_user_id
       ${supportUserId ? "WHERE m.support_user_id = ?" : ""}
       ORDER BY m.updated_at DESC, m.id`,
      ...(supportUserId ? [supportUserId] : [])
    ),
    db.all(
      `SELECT m.id AS matter_id, u.id, u.full_name FROM matters m JOIN users u ON u.role = 'attorney' AND u.is_active = 1
         AND (u.id = m.owner_user_id OR EXISTS (
           SELECT 1 FROM matter_access a WHERE a.matter_id = m.id AND a.user_id = u.id))
       ORDER BY u.full_name`
    ),
  ]);
  const byCase = new Map<string, CaseTeamRow["attorneys"]>();
  for (const a of attorneys) {
    const id = String(a.matter_id);
    byCase.set(id, [...(byCase.get(id) ?? []), { id: String(a.id), fullName: String(a.full_name) }]);
  }
  return cases.map((c) => ({
    id: String(c.id),
    title: String(c.title),
    clientName: String(c.client_name),
    clientEmail: String(c.client_email ?? ""),
    docketNumber: c.docket_number ? String(c.docket_number) : undefined,
    stage: String(c.stage) as MatterStage,
    updatedAt: String(c.updated_at),
    attorneys: byCase.get(String(c.id)) ?? [],
    support: c.support_id ? { id: String(c.support_id), fullName: String(c.support_name) } : undefined,
  }));
}

/** People who can be put on a case. */
export async function listAssignable() {
  const db = await getDb();
  const rows = await db.all(
    `SELECT id, full_name, role FROM users
     WHERE is_active = 1 AND (role = 'attorney' OR (role = 'staff' AND staff_duty = 'support')) ORDER BY full_name`
  );
  const pick = (role: string) =>
    rows.filter((r) => String(r.role) === role).map((r) => ({ id: String(r.id), fullName: String(r.full_name) }));
  return { attorneys: pick("attorney"), support: pick("staff") };
}

export async function setCaseSupport(matterId: string, userId: string | null): Promise<void> {
  const db = await getDb();
  await db.run("UPDATE matters SET support_user_id = ? WHERE id = ?", userId, matterId);
}

/** Hands a case from one attorney to another. The first one can no longer open it. */
export async function replaceAttorney(matterId: string, fromId: string | null, toId: string): Promise<void> {
  const db = await getDb();
  const matter = await db.get("SELECT owner_user_id FROM matters WHERE id = ?", matterId);
  const owns = Boolean(fromId) && String(matter?.owner_user_id ?? "") === fromId;
  await db.batch([
    ...(fromId ? [{ sql: "DELETE FROM matter_access WHERE matter_id = ? AND user_id = ?", args: [matterId, fromId] }] : []),
    {
      sql: `INSERT INTO matter_access (matter_id, user_id, access_role, granted_at) VALUES (?, ?, ?, ?)
            ON CONFLICT (matter_id, user_id) DO UPDATE SET access_role = excluded.access_role`,
      args: [matterId, toId, owns ? "owner" : "attorney", new Date().toISOString()],
    },
    ...(owns ? [{ sql: "UPDATE matters SET owner_user_id = ? WHERE id = ?", args: [toId, matterId] }] : []),
  ]);
}
