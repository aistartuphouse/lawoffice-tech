import crypto from "node:crypto";
import { getDb } from "./db";
import type {
  CaseMessage,
  ClientStatement,
  TimelineEntry,
  TimelineEntryStatus,
  UserAccount,
  UserRole,
  WorkItem,
  WorkItemKind,
  WorkItemStatus,
} from "./types";

/*
 * What people do on a case besides its documents: timeline additions, answers
 * to Steve, requests with a completion state, and messages between people.
 * Callers must have checked that the user may open the case.
 */

const text = (v: unknown) => (v === null || v === undefined ? undefined : String(v));

/* ---------- Timeline additions and corrections ---------- */

function mapTimelineEntry(r: Record<string, unknown>): TimelineEntry {
  return {
    id: String(r.id),
    matterId: String(r.matter_id),
    kind: r.kind === "correction" ? "correction" : "event",
    targetFactId: text(r.target_fact_id),
    title: String(r.title),
    description: String(r.description ?? ""),
    eventDate: text(r.event_date),
    dateText: text(r.date_text),
    status: String(r.status) as TimelineEntryStatus,
    version: Number(r.version ?? 1),
    createdByUserId: String(r.created_by_user_id),
    createdByName: text(r.created_by_name),
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
    updatedByName: text(r.updated_by_name),
    history: r.previous_json ? JSON.parse(String(r.previous_json)) : undefined,
    reviewedAt: text(r.reviewed_at),
    responseNote: text(r.response_note),
  };
}

const TIMELINE_SELECT = `SELECT e.*, u.full_name AS created_by_name, x.full_name AS updated_by_name
  FROM timeline_entries e
  LEFT JOIN users u ON u.id = e.created_by_user_id
  LEFT JOIN users x ON x.id = e.updated_by_user_id`;

export async function listTimelineEntries(matterId: string): Promise<TimelineEntry[]> {
  const db = await getDb();
  const rows = await db.all(
    `${TIMELINE_SELECT} WHERE e.matter_id = ? ORDER BY e.event_date ASC, e.created_at ASC`,
    matterId
  );
  return rows.map(mapTimelineEntry);
}

export async function getTimelineEntry(
  matterId: string,
  entryId: string
): Promise<TimelineEntry | null> {
  const db = await getDb();
  const row = await db.get(
    `${TIMELINE_SELECT} WHERE e.matter_id = ? AND e.id = ? LIMIT 1`,
    matterId,
    entryId
  );
  return row ? mapTimelineEntry(row) : null;
}

export async function insertTimelineEntry(
  entry: Pick<
    TimelineEntry,
    "matterId" | "kind" | "targetFactId" | "title" | "description" | "eventDate" | "dateText" | "status" | "createdByUserId"
  >
): Promise<string> {
  const db = await getDb();
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  await db.run(
    `INSERT INTO timeline_entries (
      id, matter_id, kind, target_fact_id, title, description, event_date,
      date_text, status, created_by_user_id, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id,
    entry.matterId,
    entry.kind,
    entry.targetFactId ?? null,
    entry.title,
    entry.description,
    entry.eventDate ?? null,
    entry.dateText ?? null,
    entry.status,
    entry.createdByUserId,
    now,
    now
  );
  return id;
}

/**
 * Saves an edit and keeps what the entry said before, with who changed it.
 * False when someone else changed it first: nothing is saved then.
 */
export async function updateTimelineEntry(
  current: TimelineEntry,
  patch: { title: string; description: string; eventDate?: string; dateText?: string },
  editor: { id: string; fullName: string; reviewed: boolean }
): Promise<boolean> {
  const db = await getDb();
  const now = new Date().toISOString();
  const history = [
    ...(current.history ?? []),
    {
      title: current.title,
      description: current.description,
      eventDate: current.eventDate,
      replacedAt: now,
      replacedByName: editor.fullName,
    },
  ];
  const res = await db.run(
    `UPDATE timeline_entries
     SET title = ?, description = ?, event_date = ?, date_text = ?, previous_json = ?, updated_at = ?,
         updated_by_user_id = ?, version = version + 1, status = ?, reviewed_by_user_id = ?, reviewed_at = ?
     WHERE id = ? AND matter_id = ? AND version = ?`,
    patch.title,
    patch.description,
    patch.eventDate ?? null,
    patch.dateText ?? null,
    JSON.stringify(history),
    now,
    editor.id,
    editor.reviewed ? "accepted" : "pending_review",
    editor.reviewed ? editor.id : null,
    editor.reviewed ? now : null,
    current.id,
    current.matterId,
    current.version
  );
  return Number(res.changes) > 0;
}

/**
 * Records the attorney's decision. An accepted correction also changes the
 * finding it was about, and keeps the earlier wording with the entry.
 */
export async function reviewTimelineEntry(
  entry: TimelineEntry,
  decision: { status: "accepted" | "declined"; reviewerId: string; note?: string }
): Promise<boolean> {
  const db = await getDb();
  const now = new Date().toISOString();
  // Takes the entry as the reviewer saw it, so a late edit can't slip through.
  const claimed = await db.run(
    "UPDATE timeline_entries SET version = version + 1 WHERE id = ? AND matter_id = ? AND version = ?",
    entry.id,
    entry.matterId,
    entry.version
  );
  if (!claimed.changes) return false;
  const target =
    entry.kind === "correction" && entry.targetFactId && decision.status === "accepted"
      ? await db.get(
          "SELECT title, summary, event_date FROM facts WHERE id = ? AND matter_id = ?",
          entry.targetFactId,
          entry.matterId
        )
      : undefined;
  await db.batch([
    {
      sql: `UPDATE timeline_entries
            SET status = ?, reviewed_by_user_id = ?, reviewed_at = ?, response_note = ?,
                previous_json = COALESCE(?, previous_json), updated_at = ?
            WHERE id = ? AND matter_id = ?`,
      args: [
        decision.status,
        decision.reviewerId,
        now,
        decision.note ?? null,
        target
          ? JSON.stringify([
              {
                title: target.title,
                description: target.summary,
                eventDate: target.event_date,
                replacedAt: now,
              },
            ])
          : null,
        now,
        entry.id,
        entry.matterId,
      ],
    },
    ...(target
      ? [
          {
            sql: `UPDATE facts SET title = ?, summary = ?, event_date = ?,
                    verification_status = 'attorney_approved'
                  WHERE id = ? AND matter_id = ?`,
            args: [
              entry.title,
              entry.description || String(target.summary),
              entry.eventDate ?? null,
              entry.targetFactId!,
              entry.matterId,
            ],
          },
        ]
      : []),
  ]);
  return true;
}

export async function deleteTimelineEntry(matterId: string, entryId: string): Promise<void> {
  const db = await getDb();
  await db.run(
    "DELETE FROM timeline_entries WHERE id = ? AND matter_id = ?",
    entryId,
    matterId
  );
}

/* ---------- Answers given to Steve ---------- */

export async function listClientStatements(matterId: string): Promise<ClientStatement[]> {
  const db = await getDb();
  const rows = await db.all(
    "SELECT * FROM client_statements WHERE matter_id = ? ORDER BY created_at ASC",
    matterId
  );
  return rows.map((r) => ({
    id: String(r.id),
    matterId: String(r.matter_id),
    userId: String(r.user_id),
    questionKey: String(r.question_key),
    question: String(r.question),
    response: String(r.response),
    status: r.status === "reviewed" ? "reviewed" : "unverified",
    createdAt: String(r.created_at),
  }));
}

/** The client's own words. Later answers are added; earlier ones are never edited. */
export async function insertClientStatement(
  s: Pick<ClientStatement, "matterId" | "userId" | "questionKey" | "question" | "response">
): Promise<ClientStatement> {
  const db = await getDb();
  const statement: ClientStatement = {
    ...s,
    id: crypto.randomUUID(),
    status: "unverified",
    createdAt: new Date().toISOString(),
  };
  await db.run(
    `INSERT INTO client_statements (
      id, matter_id, user_id, question_key, question, response, status, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, 'unverified', ?)`,
    statement.id,
    statement.matterId,
    statement.userId,
    statement.questionKey,
    statement.question,
    statement.response,
    statement.createdAt
  );
  return statement;
}

export async function markStatementsReviewed(matterId: string): Promise<void> {
  const db = await getDb();
  await db.run(
    "UPDATE client_statements SET status = 'reviewed' WHERE matter_id = ? AND status = 'unverified'",
    matterId
  );
}

/* ---------- Work items ---------- */

export const CLIENT_WORK_KINDS: readonly WorkItemKind[] = [
  "interrogatories",
  "missing_documents",
  "questionnaire",
  "discovery",
  "signature",
];

export const ATTORNEY_WORK_KINDS: readonly WorkItemKind[] = [
  "document_request",
  "red_flag",
  "review_complaint",
  "approve_demand_letter",
  "confirm_venue",
  "review_client_responses",
  "verify_evidence",
  "confirm_deadlines",
  "approve_delivery",
  "revise_draft",
  "attorney_review",
];

export const WORK_STATUSES: readonly WorkItemStatus[] = [
  "pending",
  "in_progress",
  "awaiting_client",
  "awaiting_attorney",
  "completed",
];

function mapWorkItem(r: Record<string, unknown>): WorkItem {
  return {
    id: String(r.id),
    matterId: String(r.matter_id),
    kind: String(r.kind) as WorkItemKind,
    title: String(r.title),
    detail: String(r.detail ?? ""),
    status: String(r.status) as WorkItemStatus,
    dueDate: text(r.due_date),
    refType: text(r.ref_type) as WorkItem["refType"],
    refId: text(r.ref_id),
    evidence: r.evidence_json ? JSON.parse(String(r.evidence_json)) : undefined,
    createdByUserId: text(r.created_by_user_id),
    completedAt: text(r.completed_at),
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  };
}

export async function listWorkItems(matterId: string): Promise<WorkItem[]> {
  const db = await getDb();
  const rows = await db.all(
    "SELECT * FROM work_items WHERE matter_id = ? ORDER BY created_at ASC",
    matterId
  );
  return rows.map(mapWorkItem);
}

/** Adds the item unless the same request is already open, and returns it. */
export async function openWorkItem(
  item: Pick<WorkItem, "matterId" | "kind" | "title" | "detail"> &
    Partial<Pick<WorkItem, "status" | "dueDate" | "refType" | "refId" | "createdByUserId" | "evidence">>
): Promise<WorkItem & { isNew: boolean }> {
  const db = await getDb();
  const findOpen = async () =>
    (await listWorkItems(item.matterId)).find(
      (w) =>
        w.status !== "completed" &&
        w.kind === item.kind &&
        w.refId === item.refId &&
        (item.refId || w.title === item.title)
    );
  const existing = await findOpen();
  if (existing) return { ...existing, isNew: false };
  const now = new Date().toISOString();
  const created: WorkItem = {
    ...item,
    id: crypto.randomUUID(),
    status: item.status ?? "pending",
    createdAt: now,
    updatedAt: now,
  };
  const res = await db.run(
    `INSERT INTO work_items (
      id, matter_id, kind, title, detail, status, due_date, ref_type, ref_id,
      evidence_json, created_by_user_id, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT DO NOTHING`,
    created.id,
    created.matterId,
    created.kind,
    created.title,
    created.detail,
    created.status,
    created.dueDate ?? null,
    created.refType ?? null,
    created.refId ?? null,
    created.evidence ? JSON.stringify(created.evidence) : null,
    created.createdByUserId ?? null,
    now,
    now
  );
  if (!res.changes) {
    // Someone asked for the same thing at the same moment.
    const other = await findOpen();
    if (other) return { ...other, isNew: false };
  }
  return { ...created, isNew: true };
}

/* ---------- Files sent for a request ---------- */

/** `key` is `work-<id>` for a request from counsel and `step-<id>` for a step. */
export async function linkRequestUploads(
  matterId: string,
  key: string,
  documentIds: string[],
  userId: string
): Promise<void> {
  const db = await getDb();
  const now = new Date().toISOString();
  await db.batch(
    documentIds.map((id) => ({
      sql: `INSERT INTO request_uploads (matter_id, request_key, document_id, created_by_user_id, created_at)
            VALUES (?, ?, ?, ?, ?) ON CONFLICT DO NOTHING`,
      args: [matterId, key, id, userId, now],
    }))
  );
}

export async function listRequestUploads(
  matterId: string
): Promise<Array<{ key: string; documentId: string }>> {
  const db = await getDb();
  const rows = await db.all(
    "SELECT request_key, document_id FROM request_uploads WHERE matter_id = ? ORDER BY created_at ASC",
    matterId
  );
  return rows.map((r) => ({ key: String(r.request_key), documentId: String(r.document_id) }));
}

export async function setWorkItemStatus(
  matterId: string,
  itemId: string,
  status: WorkItemStatus,
  userId: string,
  detail?: string
): Promise<WorkItem | null> {
  const db = await getDb();
  const now = new Date().toISOString();
  const done = status === "completed";
  const res = await db.run(
    `UPDATE work_items SET status = ?, completed_at = ?, completed_by_user_id = ?,
       detail = COALESCE(?, detail), updated_at = ?
     WHERE id = ? AND matter_id = ?`,
    status,
    done ? now : null,
    done ? userId : null,
    detail ?? null,
    now,
    itemId,
    matterId
  );
  if (!res.changes) return null;
  const row = await db.get("SELECT * FROM work_items WHERE id = ?", itemId);
  return row ? mapWorkItem(row) : null;
}

/* ---------- Messages between people ---------- */

export async function listCaseMessages(matterId: string): Promise<CaseMessage[]> {
  const db = await getDb();
  const [rows, docs] = await Promise.all([
    db.all(
      "SELECT * FROM case_messages WHERE matter_id = ? ORDER BY created_at ASC, id ASC",
      matterId
    ),
    db.all("SELECT id, filename FROM documents WHERE matter_id = ?", matterId),
  ]);
  const names = new Map(docs.map((d) => [String(d.id), String(d.filename)]));
  return rows.map((r) => ({
    id: String(r.id),
    matterId: String(r.matter_id),
    senderUserId: String(r.sender_user_id),
    senderName: String(r.sender_name),
    senderRole: String(r.sender_role) as UserRole,
    body: String(r.body),
    attachments: (JSON.parse(String(r.attachment_ids_json || "[]")) as string[]).map(
      (id) => ({ id, filename: names.get(id) ?? "Removed file" })
    ),
    createdAt: String(r.created_at),
  }));
}

export async function insertCaseMessage(
  matterId: string,
  sender: UserAccount,
  body: string,
  attachmentIds: string[]
): Promise<void> {
  const db = await getDb();
  const now = new Date().toISOString();
  await db.run(
    `INSERT INTO case_messages (
      id, matter_id, sender_user_id, sender_name, sender_role, body, attachment_ids_json, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    crypto.randomUUID(),
    matterId,
    sender.id,
    sender.fullName,
    sender.role,
    body,
    JSON.stringify(attachmentIds),
    now
  );
  await markMessagesRead(matterId, sender.id, now);
}

export async function markMessagesRead(
  matterId: string,
  userId: string,
  at = new Date().toISOString()
): Promise<void> {
  const db = await getDb();
  await db.run(
    `INSERT INTO case_message_reads (matter_id, user_id, last_read_at) VALUES (?, ?, ?)
     ON CONFLICT (matter_id, user_id) DO UPDATE SET last_read_at = excluded.last_read_at`,
    matterId,
    userId,
    at
  );
}

export interface InboxThread {
  matterId: string;
  caseTitle: string;
  unread: number;
  lastMessage?: { senderName: string; body: string; createdAt: string };
}

/**
 * One conversation per case the user is part of. An administrator's oversight
 * of every case does not put them in every conversation.
 */
export async function listInbox(userId: string): Promise<InboxThread[]> {
  const db = await getDb();
  // Someone moved to the help or billing desk no longer reads case messages.
  const cases = await db.all(
    `SELECT m.id, m.title, m.updated_at FROM matters m
     WHERE NOT EXISTS (SELECT 1 FROM users u WHERE u.id = ? AND u.role = 'staff' AND u.staff_duty IN ('support', 'billing'))
       AND (m.owner_user_id = ?
        OR EXISTS (SELECT 1 FROM matter_access a WHERE a.matter_id = m.id AND a.user_id = ?))`,
    userId,
    userId,
    userId
  );
  const threads = await Promise.all(
    cases.map(async (c): Promise<InboxThread & { sort: string }> => {
      const id = String(c.id);
      const [last, unread] = await Promise.all([
        db.get(
          `SELECT sender_name, body, created_at FROM case_messages
           WHERE matter_id = ? ORDER BY created_at DESC LIMIT 1`,
          id
        ),
        db.get(
          `SELECT COUNT(*) AS n FROM case_messages
           WHERE matter_id = ? AND sender_user_id <> ? AND created_at > COALESCE(
             (SELECT last_read_at FROM case_message_reads WHERE matter_id = ? AND user_id = ?), '')`,
          id,
          userId,
          id,
          userId
        ),
      ]);
      return {
        matterId: id,
        caseTitle: String(c.title),
        unread: Number(unread?.n ?? 0),
        lastMessage: last
          ? {
              senderName: String(last.sender_name),
              body: String(last.body),
              createdAt: String(last.created_at),
            }
          : undefined,
        sort: last ? `1${last.created_at}` : `0${c.updated_at}`,
      };
    })
  );
  return threads
    .sort((a, b) => b.sort.localeCompare(a.sort))
    .map(({ sort: _sort, ...thread }) => thread);
}
