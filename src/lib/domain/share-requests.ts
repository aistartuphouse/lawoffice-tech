import crypto from "node:crypto";
import { getDb, listMatterAccessUsers } from "./db";
import type { Matter, ShareRequest, UserAccount } from "./types";

/*
 * A client asks for an attorney to see their case. Nothing is shared until
 * someone who manages access to the case approves it.
 */

/** How long a client's alert about a decision stays in Messages. */
const NEWS_MS = 14 * 24 * 60 * 60_000;

const SELECT = `SELECT s.*, m.title AS case_title, u.full_name AS requested_by_name
  FROM share_requests s
  JOIN matters m ON m.id = s.matter_id
  LEFT JOIN users u ON u.id = s.requested_by_user_id`;

const mapRequest = (r: Record<string, unknown>): ShareRequest => ({
  id: String(r.id),
  matterId: String(r.matter_id),
  caseTitle: String(r.case_title),
  requestedByUserId: String(r.requested_by_user_id),
  requestedByName: r.requested_by_name ? String(r.requested_by_name) : "The client",
  attorneyEmail: String(r.attorney_email),
  note: String(r.note ?? ""),
  status: String(r.status) as ShareRequest["status"],
  createdAt: String(r.created_at),
  decidedAt: r.decided_at ? String(r.decided_at) : undefined,
});

/** Administrators, and the attorneys on a case, decide who else may see it. */
export async function canManageSharing(user: UserAccount, matter: Matter): Promise<boolean> {
  if (user.role === "admin") return true;
  if (user.role !== "attorney" && user.role !== "staff") return false;
  if (matter.ownerUserId === user.id) return true;
  return (await listMatterAccessUsers(matter.id)).some(
    (m) => m.userId === user.id && (m.accessRole === "owner" || m.accessRole === "attorney")
  );
}

export async function listShareRequests(matterId: string): Promise<ShareRequest[]> {
  const db = await getDb();
  const rows = await db.all(`${SELECT} WHERE s.matter_id = ? ORDER BY s.created_at DESC`, matterId);
  return rows.map(mapRequest);
}

/** What belongs in this person's alerts: decisions to make, or news about their own requests. */
export async function listShareNews(user: UserAccount): Promise<ShareRequest[]> {
  const db = await getDb();
  if (user.role === "client") {
    const rows = await db.all(
      `${SELECT} WHERE s.requested_by_user_id = ? AND s.status IN ('approved', 'declined') AND s.decided_at > ?
         AND (m.owner_user_id = ? OR EXISTS (
           SELECT 1 FROM matter_access a WHERE a.matter_id = m.id AND a.user_id = ?))
       ORDER BY s.decided_at DESC`,
      user.id,
      new Date(Date.now() - NEWS_MS).toISOString(),
      user.id,
      user.id
    );
    return rows.map(mapRequest);
  }
  if (user.role === "admin") {
    const rows = await db.all(`${SELECT} WHERE s.status = 'pending' ORDER BY s.created_at ASC`);
    return rows.map(mapRequest);
  }
  const rows = await db.all(
    `${SELECT} WHERE s.status = 'pending' AND (m.owner_user_id = ? OR EXISTS (
       SELECT 1 FROM matter_access a
       WHERE a.matter_id = m.id AND a.user_id = ? AND a.access_role IN ('owner', 'attorney')))
     ORDER BY s.created_at ASC`,
    user.id,
    user.id
  );
  return rows.map(mapRequest);
}

export async function insertShareRequest(
  r: Pick<ShareRequest, "matterId" | "requestedByUserId" | "attorneyEmail" | "note">
): Promise<void> {
  const db = await getDb();
  await db.run(
    `INSERT INTO share_requests (
       id, matter_id, requested_by_user_id, attorney_email, note, status, created_at
     ) VALUES (?, ?, ?, ?, ?, 'pending', ?)`,
    crypto.randomUUID(),
    r.matterId,
    r.requestedByUserId,
    r.attorneyEmail,
    r.note,
    new Date().toISOString()
  );
}

/** False when it was already decided or taken back, so two people can't both decide. */
export async function closeShareRequest(
  id: string,
  status: "approved" | "declined" | "cancelled",
  userId: string
): Promise<boolean> {
  const db = await getDb();
  const res = await db.run(
    `UPDATE share_requests SET status = ?, decided_by_user_id = ?, decided_at = ?
     WHERE id = ? AND status = 'pending'`,
    status,
    userId,
    new Date().toISOString(),
    id
  );
  return Number(res.changes) > 0;
}

export async function reopenShareRequest(id: string): Promise<void> {
  const db = await getDb();
  await db.run(
    "UPDATE share_requests SET status = 'pending', decided_by_user_id = NULL, decided_at = NULL WHERE id = ?",
    id
  );
}
