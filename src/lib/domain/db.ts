import path from "node:path";
import crypto from "node:crypto";
import {
  getMatterAnalysisStatus,
  type AnalysisJobStatus,
} from "./analysis-jobs";
import {
  createLocalSqliteClient,
  createPostgresClient,
  getDataDir,
  resolveCloudSqlAuthType,
  resolveCloudSqlIpType,
  type CloudSqlConnectionInput,
  type DbClient,
  type SqlValue,
} from "./db-client";
import {
  deleteMatterFiles,
  getOriginalsDir,
  getUploadsDir,
  getWorkingDir,
} from "./storage";
import { scrubAuditEvent, scrubDocument, scrubRiskFlag } from "./legacy-text";
import type {
  ActiveProviderId,
  AuditEvent,
  ClarificationQuestion,
  ClientNextStep,
  ClientProfile,
  ClientRoleAssessment,
  ContradictionFlag,
  CoverageSummary,
  DeadlineEntryType,
  DeadlineKind,
  DeadlineSuggestionStatus,
  DisputeElementAssessment,
  DocumentPage,
  ExtractedFact,
  LegalDraft,
  LegalDraftFormatStyle,
  LegalDraftTaskType,
  LinkedClient,
  Matter,
  MatterChatMessage,
  MatterDeadline,
  MatterOwnerSummary,
  MatterQueueItem,
  MatterWorkspace,
  OpposingPartyAssessment,
  PilotStageTiming,
  SecurityAuditLog,
  SourceQuoteAnchor,
  TrustMetrics,
  UploadedDocument,
  UserAccount,
  UserRole,
  VerificationStatus,
} from "./types";

import {
  CLIENT_WORK_KINDS,
  listClientStatements,
  listTimelineEntries,
  listWorkItems,
} from "./case-activity";
import { caseTitle, isPlaceholderTitle } from "./case-title";

export { getDataDir, getOriginalsDir, getUploadsDir, getWorkingDir };

const globalForDb = globalThis as unknown as {
  __jaDb?: DbClient;
  __jaDbKey?: string;
  __jaSchemaVersion?: number;
  __jaDbInitPromise?: Promise<DbClient>;
};

/**
 * Bump when initSchema gains a table, column or index. The connection is cached
 * on globalThis and survives dev hot reloads, so without this a running server
 * would keep using the old schema until restarted.
 */
const SCHEMA_VERSION = 15;

async function ensureColumns(
  db: DbClient,
  table: string,
  migrations: Array<{ column: string; definition: string }>
) {
  const cols =
    db.dialect === "postgres"
      ? await db.all<{ name: string }>(
          `SELECT column_name AS name
           FROM information_schema.columns
           WHERE table_schema = current_schema() AND table_name = ?`,
          table
        )
      : await db.all<{ name: string }>(`PRAGMA table_info(${table})`);

  for (const m of migrations) {
    if (!cols.some((c) => c.name === m.column)) {
      try {
        const stmt =
          db.dialect === "postgres"
            ? `ALTER TABLE ${table} ADD COLUMN IF NOT EXISTS ${m.column} ${m.definition}`
            : `ALTER TABLE ${table} ADD COLUMN ${m.column} ${m.definition}`;
        await db.exec(stmt);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (!/duplicate column name|already exists/i.test(msg)) {
          throw err;
        }
      }
    }
  }
}

/** Case numbers read MAT-26084: the two digit year, then a running number. */
async function nextCaseNumber(db: DbClient, createdAt: string): Promise<string> {
  const year = /^\d{2}(\d{2})/.exec(createdAt)?.[1] ?? "00";
  const prefix = `MAT-${year}`;
  const rows = await db.all(
    "SELECT case_number FROM matters WHERE case_number LIKE ?",
    `${prefix}%`
  );
  const highest = rows.reduce((max, r) => {
    const n = Number(String(r.case_number).slice(prefix.length));
    return Number.isInteger(n) && n > max ? n : max;
  }, 0);
  return `${prefix}${String(highest + 1).padStart(3, "0")}`;
}

/** Gives cases from before case numbers existed one each, oldest first. */
async function assignMissingCaseNumbers(db: DbClient) {
  const rows = await db.all(
    "SELECT * FROM matters WHERE case_number IS NULL ORDER BY created_at ASC, id ASC"
  );
  for (const r of rows) {
    const matter = mapMatterRow(r);
    const isPlaceholder = isPlaceholderTitle(matter.title);
    await db.run(
      "UPDATE matters SET case_number = ?, title = ?, title_source = ? WHERE id = ? AND case_number IS NULL",
      await nextCaseNumber(db, matter.createdAt),
      isPlaceholder ? caseTitle(matter) : matter.title,
      isPlaceholder ? "auto" : "user",
      matter.id
    );
  }
}

/** Audit entries can be added but never changed or removed, whoever asks. */
async function protectAuditLog(db: DbClient) {
  if (db.dialect === "sqlite") {
    await db.exec(`
      CREATE TRIGGER IF NOT EXISTS security_audit_no_update
      BEFORE UPDATE ON security_audit_logs
      BEGIN SELECT RAISE(ABORT, 'The audit log is append-only'); END;
      CREATE TRIGGER IF NOT EXISTS security_audit_no_delete
      BEFORE DELETE ON security_audit_logs
      BEGIN SELECT RAISE(ABORT, 'The audit log is append-only'); END;
    `);
    return;
  }
  const existing = await db.get(
    `SELECT 1 FROM pg_trigger
     WHERE tgname = 'security_audit_append_only'
       AND tgrelid = 'security_audit_logs'::regclass LIMIT 1`
  );
  if (existing) return;
  await db.exec(`
    CREATE OR REPLACE FUNCTION security_audit_append_only() RETURNS trigger AS $$
    BEGIN RAISE EXCEPTION 'The audit log is append-only'; END;
    $$ LANGUAGE plpgsql;
    CREATE TRIGGER security_audit_append_only
    BEFORE UPDATE OR DELETE ON security_audit_logs
    FOR EACH ROW EXECUTE FUNCTION security_audit_append_only();
  `);
}

async function initSchema(db: DbClient) {
  if (db.dialect === "sqlite") {
    await db.exec("PRAGMA foreign_keys = ON;");
  }

  const schemaDdl = `
    CREATE TABLE IF NOT EXISTS matters (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      client_name TEXT NOT NULL,
      client_email TEXT NOT NULL,
      opposing_party TEXT NOT NULL,
      opposing_aliases_json TEXT NOT NULL DEFAULT '[]',
      jurisdiction TEXT NOT NULL,
      dispute_type TEXT NOT NULL,
      claimed_amount_cents BIGINT,
      hard_deadline_date TEXT,
      hard_deadline_reason TEXT,
      client_summary TEXT NOT NULL,
      stage TEXT NOT NULL,
      urgency TEXT NOT NULL,
      conflict_status TEXT NOT NULL,
      conflict_notes TEXT,
      engagement_acknowledged INTEGER NOT NULL DEFAULT 0,
      extraction_provider TEXT NOT NULL DEFAULT 'deterministic',
      governing_law TEXT,
      venue_or_arbitration TEXT,
      cure_period_days INTEGER,
      liability_cap_cents BIGINT,
      legal_plan_json TEXT,
      client_next_steps_json TEXT,
      owner_user_id TEXT,
      is_sample INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS documents (
      id TEXT PRIMARY KEY,
      matter_id TEXT NOT NULL REFERENCES matters(id) ON DELETE CASCADE,
      filename TEXT NOT NULL,
      relative_path TEXT,
      mime_type TEXT NOT NULL,
      size_bytes BIGINT NOT NULL,
      sha256 TEXT NOT NULL,
      doc_kind TEXT NOT NULL,
      ingestion_status TEXT NOT NULL,
      status_note TEXT,
      duplicate_of_doc_id TEXT,
      page_count INTEGER NOT NULL DEFAULT 1,
      unreadable_pages_json TEXT,
      ocr_pages_json TEXT,
      original_path TEXT,
      storage_path TEXT NOT NULL,
      uploaded_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS document_pages (
      id TEXT PRIMARY KEY,
      document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
      page_number INTEGER NOT NULL,
      text_content TEXT NOT NULL,
      readability_status TEXT,
      uncertain_segments_json TEXT,
      email_meta_json TEXT
    );

    CREATE TABLE IF NOT EXISTS facts (
      id TEXT PRIMARY KEY,
      matter_id TEXT NOT NULL REFERENCES matters(id) ON DELETE CASCADE,
      category TEXT NOT NULL,
      element_key TEXT,
      title TEXT NOT NULL,
      summary TEXT NOT NULL,
      event_date TEXT,
      amount_cents BIGINT,
      source_type TEXT NOT NULL,
      verification_status TEXT NOT NULL,
      anchor_json TEXT,
      attorney_note TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS dispute_elements (
      id TEXT PRIMARY KEY,
      matter_id TEXT NOT NULL REFERENCES matters(id) ON DELETE CASCADE,
      element_key TEXT NOT NULL,
      label TEXT NOT NULL,
      status TEXT NOT NULL,
      summary TEXT NOT NULL,
      supporting_fact_ids_json TEXT NOT NULL DEFAULT '[]',
      missing_details_json TEXT NOT NULL DEFAULT '[]'
    );

    CREATE TABLE IF NOT EXISTS contradictions (
      id TEXT PRIMARY KEY,
      matter_id TEXT NOT NULL REFERENCES matters(id) ON DELETE CASCADE,
      severity TEXT NOT NULL,
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      related_fact_ids_json TEXT NOT NULL DEFAULT '[]',
      resolved INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS clarification_questions (
      id TEXT PRIMARY KEY,
      matter_id TEXT NOT NULL REFERENCES matters(id) ON DELETE CASCADE,
      question TEXT NOT NULL,
      reason TEXT NOT NULL,
      related_fact_id TEXT,
      status TEXT NOT NULL DEFAULT 'pending',
      client_answer TEXT,
      answered_at TEXT
    );

    CREATE TABLE IF NOT EXISTS audit_events (
      id TEXT PRIMARY KEY,
      matter_id TEXT NOT NULL REFERENCES matters(id) ON DELETE CASCADE,
      actor TEXT NOT NULL,
      action TEXT NOT NULL,
      detail TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS pilot_stage_timings (
      id TEXT PRIMARY KEY,
      matter_id TEXT NOT NULL REFERENCES matters(id) ON DELETE CASCADE,
      stage TEXT NOT NULL,
      duration_ms BIGINT NOT NULL,
      actor TEXT NOT NULL,
      notes TEXT,
      recorded_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT UNIQUE NOT NULL,
      full_name TEXT NOT NULL,
      role TEXT NOT NULL,
      organization TEXT,
      phone TEXT,
      address TEXT,
      avatar_data_url TEXT,
      preferences_json TEXT,
      password_hash TEXT NOT NULL,
      password_algo TEXT NOT NULL DEFAULT 'scrypt-v1',
      is_active INTEGER NOT NULL DEFAULT 1,
      failed_attempts INTEGER NOT NULL DEFAULT 0,
      locked_until TEXT,
      created_at TEXT NOT NULL,
      last_login_at TEXT
    );

    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      token_hash TEXT UNIQUE NOT NULL,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      revoked_at TEXT,
      user_agent TEXT
    );

    CREATE TABLE IF NOT EXISTS matter_access (
      matter_id TEXT NOT NULL REFERENCES matters(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      access_role TEXT NOT NULL,
      granted_at TEXT NOT NULL,
      PRIMARY KEY (matter_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS security_audit_logs (
      id TEXT PRIMARY KEY,
      user_id TEXT,
      event_type TEXT NOT NULL,
      target_matter_id TEXT,
      detail TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS auth_rate_limits (
      key TEXT PRIMARY KEY,
      count INTEGER NOT NULL,
      reset_at BIGINT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS matter_deadlines (
      id TEXT PRIMARY KEY,
      matter_id TEXT NOT NULL REFERENCES matters(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      due_date TEXT NOT NULL,
      kind TEXT NOT NULL,
      priority TEXT NOT NULL DEFAULT 'normal',
      description TEXT,
      completed INTEGER NOT NULL DEFAULT 0,
      source TEXT NOT NULL DEFAULT 'user',
      entry_type TEXT NOT NULL DEFAULT 'official',
      suggestion_status TEXT,
      created_by_user_id TEXT,
      attorney_response_note TEXT,
      related_fact_id TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS matter_chat_messages (
      id TEXT PRIMARY KEY,
      matter_id TEXT NOT NULL REFERENCES matters(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL,
      role TEXT NOT NULL,
      content TEXT NOT NULL,
      citations_json TEXT,
      attachments_json TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS analysis_jobs (
      matter_id TEXT PRIMARY KEY REFERENCES matters(id) ON DELETE CASCADE,
      running INTEGER NOT NULL DEFAULT 1,
      phase TEXT NOT NULL,
      started_at TEXT NOT NULL,
      queued_runs INTEGER NOT NULL DEFAULT 0,
      needs_continuation INTEGER NOT NULL DEFAULT 0,
      stall_retries INTEGER NOT NULL DEFAULT 0,
      last_pending_count INTEGER,
      last_scanned_pages INTEGER,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS matter_drafts (
      id TEXT PRIMARY KEY,
      matter_id TEXT NOT NULL REFERENCES matters(id) ON DELETE CASCADE,
      task_type TEXT NOT NULL,
      title TEXT NOT NULL,
      format_style TEXT NOT NULL,
      metadata_json TEXT NOT NULL DEFAULT '{}',
      sections_json TEXT NOT NULL DEFAULT '[]',
      citations_json TEXT NOT NULL DEFAULT '[]',
      provider_used TEXT NOT NULL DEFAULT 'deterministic',
      status TEXT NOT NULL DEFAULT 'draft',
      created_by_user_id TEXT,
      visibility TEXT NOT NULL DEFAULT 'shared',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS oauth_accounts (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      provider TEXT NOT NULL,
      provider_user_id TEXT NOT NULL,
      provider_email TEXT,
      provider_name TEXT,
      created_at TEXT NOT NULL,
      last_used_at TEXT,
      UNIQUE (provider, provider_user_id)
    );

    CREATE TABLE IF NOT EXISTS oauth_states (
      state_hash TEXT PRIMARY KEY,
      tx_id_hash TEXT NOT NULL,
      provider TEXT NOT NULL,
      intent TEXT NOT NULL DEFAULT 'login',
      link_user_id TEXT,
      code_verifier TEXT NOT NULL,
      next_path TEXT NOT NULL DEFAULT '/portal',
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS timeline_entries (
      id TEXT PRIMARY KEY,
      matter_id TEXT NOT NULL REFERENCES matters(id) ON DELETE CASCADE,
      kind TEXT NOT NULL DEFAULT 'event',
      target_fact_id TEXT,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      event_date TEXT,
      status TEXT NOT NULL DEFAULT 'pending_review',
      created_by_user_id TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      reviewed_by_user_id TEXT,
      reviewed_at TEXT,
      response_note TEXT,
      previous_json TEXT
    );

    CREATE TABLE IF NOT EXISTS client_statements (
      id TEXT PRIMARY KEY,
      matter_id TEXT NOT NULL REFERENCES matters(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL,
      question_key TEXT NOT NULL,
      question TEXT NOT NULL,
      response TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'unverified',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS work_items (
      id TEXT PRIMARY KEY,
      matter_id TEXT NOT NULL REFERENCES matters(id) ON DELETE CASCADE,
      kind TEXT NOT NULL,
      title TEXT NOT NULL,
      detail TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending',
      due_date TEXT,
      ref_type TEXT,
      ref_id TEXT,
      created_by_user_id TEXT,
      completed_by_user_id TEXT,
      completed_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS case_messages (
      id TEXT PRIMARY KEY,
      matter_id TEXT NOT NULL REFERENCES matters(id) ON DELETE CASCADE,
      sender_user_id TEXT NOT NULL,
      sender_name TEXT NOT NULL,
      sender_role TEXT NOT NULL,
      body TEXT NOT NULL,
      attachment_ids_json TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS case_message_reads (
      matter_id TEXT NOT NULL REFERENCES matters(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL,
      last_read_at TEXT NOT NULL,
      PRIMARY KEY (matter_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS assistant_state (
      user_id TEXT NOT NULL,
      matter_id TEXT NOT NULL,
      state_json TEXT NOT NULL DEFAULT '{}',
      updated_at TEXT NOT NULL,
      PRIMARY KEY (user_id, matter_id)
    );

    CREATE TABLE IF NOT EXISTS support_requests (
      id TEXT PRIMARY KEY,
      user_id TEXT,
      name TEXT NOT NULL,
      email TEXT NOT NULL,
      topic TEXT NOT NULL,
      message TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'open',
      created_at TEXT NOT NULL,
      handled_by_user_id TEXT,
      handled_at TEXT
    );

    CREATE TABLE IF NOT EXISTS service_requests (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      matter_id TEXT,
      plan_id TEXT NOT NULL,
      price_cents BIGINT NOT NULL,
      status TEXT NOT NULL DEFAULT 'requested',
      checkout_session_id TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS subscriptions (
      user_id TEXT PRIMARY KEY,
      plan_id TEXT,
      status TEXT NOT NULL,
      stripe_customer_id TEXT,
      stripe_subscription_id TEXT,
      current_period_end TEXT,
      cancel_at_period_end INTEGER NOT NULL DEFAULT 0,
      last_event_at BIGINT NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS billing_events (
      id TEXT PRIMARY KEY,
      event_type TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS reminder_log (
      dedupe_key TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      matter_id TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS share_requests (
      id TEXT PRIMARY KEY,
      matter_id TEXT NOT NULL REFERENCES matters(id) ON DELETE CASCADE,
      requested_by_user_id TEXT NOT NULL,
      attorney_email TEXT NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending',
      created_at TEXT NOT NULL,
      decided_by_user_id TEXT,
      decided_at TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_share_requests_matter ON share_requests(matter_id, status);
    CREATE INDEX IF NOT EXISTS idx_timeline_entries_matter ON timeline_entries(matter_id, event_date);
    CREATE INDEX IF NOT EXISTS idx_client_statements_matter ON client_statements(matter_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_work_items_matter ON work_items(matter_id, status);
    CREATE INDEX IF NOT EXISTS idx_case_messages_matter ON case_messages(matter_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_support_requests_status ON support_requests(status, created_at);
    CREATE INDEX IF NOT EXISTS idx_sessions_token_hash ON sessions(token_hash);
    CREATE INDEX IF NOT EXISTS idx_oauth_accounts_user_id ON oauth_accounts(user_id);
    CREATE INDEX IF NOT EXISTS idx_deadlines_matter_date ON matter_deadlines(matter_id, due_date);
    CREATE INDEX IF NOT EXISTS idx_chat_matter_user ON matter_chat_messages(matter_id, user_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_drafts_matter_updated ON matter_drafts(matter_id, updated_at);
  `;

  try {
    await db.exec(schemaDdl);
  } catch (err) {
    // Concurrent serverless cold starts against an empty Postgres DB can race on
    // CREATE TABLE IF NOT EXISTS (pg_type_typname_nsp_index). Retry once.
    const msg = err instanceof Error ? err.message : String(err);
    if (db.dialect === "postgres" && /pg_type_typname_nsp_index|already exists/i.test(msg)) {
      await new Promise((r) => setTimeout(r, 50));
      await db.exec(schemaDdl);
    } else {
      throw err;
    }
  }

  // Safe idempotent column migrations for existing databases
  await ensureColumns(db, "matters", [
    { column: "owner_user_id", definition: "TEXT" },
    { column: "legal_plan_json", definition: "TEXT" },
    { column: "client_next_steps_json", definition: "TEXT" },
    { column: "client_role_json", definition: "TEXT" },
    { column: "opposing_party_json", definition: "TEXT" },
    { column: "case_number", definition: "TEXT" },
    { column: "docket_number", definition: "TEXT" },
    { column: "court_name", definition: "TEXT" },
    { column: "title_source", definition: "TEXT NOT NULL DEFAULT 'auto'" },
  ]);
  await assignMissingCaseNumbers(db);
  await db.exec(
    "CREATE UNIQUE INDEX IF NOT EXISTS idx_matters_case_number ON matters(case_number)"
  );

  // Must run after the owner_user_id migration: older databases lack the column.
  await db.exec(
    "CREATE INDEX IF NOT EXISTS idx_matters_owner_user_id ON matters(owner_user_id)"
  );

  await ensureColumns(db, "documents", [
    { column: "relative_path", definition: "TEXT" },
    { column: "unreadable_pages_json", definition: "TEXT" },
    { column: "ocr_pages_json", definition: "TEXT" },
    { column: "original_path", definition: "TEXT" },
    { column: "description", definition: "TEXT" },
    { column: "replaces_document_id", definition: "TEXT" },
  ]);

  await ensureColumns(db, "document_pages", [
    { column: "readability_status", definition: "TEXT" },
    { column: "uncertain_segments_json", definition: "TEXT" },
  ]);

  await ensureColumns(db, "users", [
    { column: "phone", definition: "TEXT" },
    { column: "address", definition: "TEXT" },
    { column: "avatar_data_url", definition: "TEXT" },
    { column: "preferences_json", definition: "TEXT" },
    { column: "is_super_admin", definition: "INTEGER NOT NULL DEFAULT 0" },
  ]);

  await ensureColumns(db, "matter_drafts", [
    { column: "approved_by_user_id", definition: "TEXT" },
    { column: "approved_at", definition: "TEXT" },
  ]);

  await ensureColumns(db, "matter_chat_messages", [
    { column: "attachments_json", definition: "TEXT" },
  ]);

  await ensureColumns(db, "security_audit_logs", [
    { column: "target_user_id", definition: "TEXT" },
    { column: "previous_value", definition: "TEXT" },
    { column: "new_value", definition: "TEXT" },
    { column: "result", definition: "TEXT NOT NULL DEFAULT 'success'" },
  ]);
  await protectAuditLog(db);

  await ensureColumns(db, "analysis_jobs", [
    { column: "needs_continuation", definition: "INTEGER NOT NULL DEFAULT 0" },
    { column: "stall_retries", definition: "INTEGER NOT NULL DEFAULT 0" },
    { column: "last_pending_count", definition: "INTEGER" },
    { column: "last_scanned_pages", definition: "INTEGER" },
  ]);

  await ensureColumns(db, "matter_deadlines", [
    { column: "entry_type", definition: "TEXT NOT NULL DEFAULT 'official'" },
    { column: "suggestion_status", definition: "TEXT" },
    { column: "created_by_user_id", definition: "TEXT" },
    { column: "attorney_response_note", definition: "TEXT" },
  ]);
}

function resolveConnectionTarget():
  | { key: string; mode: "local"; urlOrPath: string }
  | { key: string; mode: "postgres"; target: string | CloudSqlConnectionInput } {
  // Explicit JA_DB_PATH always stays local (keeps unit tests isolated even if DATABASE_URL is set).
  const explicitLocal = process.env.JA_DB_PATH?.trim();
  if (explicitLocal) {
    return {
      key: `local:${explicitLocal}`,
      mode: "local",
      urlOrPath: explicitLocal,
    };
  }

  const postgresUrl =
    process.env.DATABASE_URL?.trim() ||
    process.env.SUPABASE_DB_URL?.trim() ||
    process.env.POSTGRES_URL?.trim() ||
    process.env.POSTGRES_PRISMA_URL?.trim() ||
    process.env.POSTGRES_URL_NON_POOLING?.trim();

  const cloudSqlConnectionName = process.env.CLOUD_SQL_CONNECTION_NAME?.trim();
  if (cloudSqlConnectionName) {
    const user =
      process.env.CLOUD_SQL_USER?.trim() || process.env.PGUSER?.trim();
    const database =
      process.env.CLOUD_SQL_DATABASE?.trim() || process.env.PGDATABASE?.trim();
    const ipType = resolveCloudSqlIpType();
    const authType = resolveCloudSqlAuthType();
    const hasExplicitCloudSqlPassword =
      process.env.CLOUD_SQL_PASSWORD !== undefined ||
      process.env.PGPASSWORD !== undefined;
    // Prefer DATABASE_URL when set; avoid pulling credentials from leftover SUPABASE_DB_URL
    // if explicit Cloud SQL user/password vars were provided.
    const credentialUrl =
      process.env.DATABASE_URL?.trim() ||
      (!user && !hasExplicitCloudSqlPassword ? postgresUrl : undefined);

    return {
      key: [
        "cloudsql",
        cloudSqlConnectionName,
        ipType,
        authType,
        user || "",
        database || "",
        credentialUrl || "",
      ].join(":"),
      mode: "postgres",
      target: {
        instanceConnectionName: cloudSqlConnectionName,
        connectionString: credentialUrl,
        user,
        database,
        ipType,
        authType,
      },
    };
  }

  if (postgresUrl) {
    return {
      key: `postgres:${postgresUrl}`,
      mode: "postgres",
      target: postgresUrl,
    };
  }

  const localPath = path.join(getDataDir(), "justice-amplified.db");
  return {
    key: `local:${localPath}`,
    mode: "local",
    urlOrPath: localPath,
  };
}

export async function getDb(): Promise<DbClient> {
  const target = resolveConnectionTarget();

  if (globalForDb.__jaDb && globalForDb.__jaDbKey === target.key) {
    if (globalForDb.__jaSchemaVersion !== SCHEMA_VERSION) {
      await initSchema(globalForDb.__jaDb);
      globalForDb.__jaSchemaVersion = SCHEMA_VERSION;
    }
    return globalForDb.__jaDb;
  }

  if (globalForDb.__jaDbInitPromise && globalForDb.__jaDbKey === target.key) {
    return globalForDb.__jaDbInitPromise;
  }

  if (globalForDb.__jaDb && globalForDb.__jaDbKey !== target.key) {
    try {
      await globalForDb.__jaDb.close();
    } catch {
      // ignore close errors when switching database targets
    }
    globalForDb.__jaDb = undefined;
  }

  globalForDb.__jaDbKey = target.key;
  const initPromise = (async () => {
    const db =
      target.mode === "postgres"
        ? await createPostgresClient(target.target)
        : await createLocalSqliteClient(target.urlOrPath);
    await initSchema(db);
    globalForDb.__jaDb = db;
    globalForDb.__jaSchemaVersion = SCHEMA_VERSION;
    return db;
  })();

  globalForDb.__jaDbInitPromise = initPromise;
  try {
    return await initPromise;
  } catch (err) {
    if (globalForDb.__jaDbInitPromise === initPromise) {
      globalForDb.__jaDbInitPromise = undefined;
      globalForDb.__jaDbKey = undefined;
    }
    throw err;
  }
}

export async function resetDbConnectionForTests(): Promise<void> {
  globalForDb.__jaDbInitPromise = undefined;
  if (globalForDb.__jaDb) {
    try {
      await globalForDb.__jaDb.close();
    } catch {
      // ignore close errors in tests
    }
  }
  globalForDb.__jaDb = undefined;
  globalForDb.__jaDbKey = undefined;
  globalForDb.__jaSchemaVersion = undefined;
}

function parseClientRole(raw: unknown): ClientRoleAssessment | undefined {
  if (!raw) return undefined;
  try {
    const v = JSON.parse(String(raw)) as ClientRoleAssessment;
    return v && (v.role === "plaintiff" || v.role === "defendant" || v.role === "undetermined")
      ? { ...v, evidence: Array.isArray(v.evidence) ? v.evidence : [] }
      : undefined;
  } catch {
    return undefined;
  }
}

function parseOpposingPartyAssessment(raw: unknown): OpposingPartyAssessment | undefined {
  if (!raw) return undefined;
  try {
    const v = JSON.parse(String(raw)) as OpposingPartyAssessment;
    return v && typeof v.name === "string" && v.name.trim().length > 0
      ? {
          ...v,
          aliases: Array.isArray(v.aliases) ? v.aliases : [],
          evidence: Array.isArray(v.evidence) ? v.evidence : [],
        }
      : undefined;
  } catch {
    return undefined;
  }
}

/** Stores (or clears, with null) the assessment of which side the client is on. */
export async function setClientRoleAssessment(
  id: string,
  assessment: ClientRoleAssessment | null
): Promise<Matter | null> {
  const db = await getDb();
  const res = await db.run(
    "UPDATE matters SET client_role_json = ?, updated_at = ? WHERE id = ?",
    assessment ? JSON.stringify(assessment) : null,
    new Date().toISOString(),
    id
  );
  const matter = res.changes ? await getMatter(id) : null;
  if (!matter || matter.titleSource !== "auto") return matter;
  // A name the app gave the case lists the side bringing it first.
  const title = caseTitle(matter);
  if (title === matter.title) return matter;
  await db.run("UPDATE matters SET title = ? WHERE id = ?", title, id);
  return { ...matter, title };
}

/** Stores (or clears, with null) the assessment of who the opposing party is. */
export async function setOpposingPartyAssessment(
  id: string,
  assessment: OpposingPartyAssessment | null
): Promise<Matter | null> {
  const db = await getDb();
  const res = await db.run(
    "UPDATE matters SET opposing_party_json = ?, updated_at = ? WHERE id = ?",
    assessment ? JSON.stringify(assessment) : null,
    new Date().toISOString(),
    id
  );
  return res.changes ? getMatter(id) : null;
}

function mapMatterRow(r: Record<string, unknown>): Matter {
  return {
    id: String(r.id),
    title: String(r.title),
    titleSource: r.title_source === "user" ? "user" : "auto",
    caseNumber: r.case_number ? String(r.case_number) : undefined,
    docketNumber: r.docket_number ? String(r.docket_number) : undefined,
    courtName: r.court_name ? String(r.court_name) : undefined,
    clientName: String(r.client_name),
    clientEmail: String(r.client_email),
    opposingParty: String(r.opposing_party),
    opposingAliases: JSON.parse(String(r.opposing_aliases_json || "[]")),
    jurisdiction: String(r.jurisdiction),
    disputeType: String(r.dispute_type),
    claimedAmountCents:
      r.claimed_amount_cents === null || r.claimed_amount_cents === undefined
        ? undefined
        : Number(r.claimed_amount_cents),
    hardDeadlineDate: r.hard_deadline_date ? String(r.hard_deadline_date) : undefined,
    hardDeadlineReason: r.hard_deadline_reason ? String(r.hard_deadline_reason) : undefined,
    clientSummary: String(r.client_summary),
    stage: String(r.stage) as Matter["stage"],
    urgency: String(r.urgency) as Matter["urgency"],
    conflictStatus: String(r.conflict_status) as Matter["conflictStatus"],
    conflictNotes: r.conflict_notes ? String(r.conflict_notes) : undefined,
    engagementAcknowledged: Boolean(r.engagement_acknowledged),
    extractionProvider: String(r.extraction_provider || "deterministic"),
    governingLaw: r.governing_law ? String(r.governing_law) : undefined,
    venueOrArbitration: r.venue_or_arbitration ? String(r.venue_or_arbitration) : undefined,
    curePeriodDays:
      r.cure_period_days === null || r.cure_period_days === undefined
        ? undefined
        : Number(r.cure_period_days),
    liabilityCapCents:
      r.liability_cap_cents === null || r.liability_cap_cents === undefined
        ? undefined
        : Number(r.liability_cap_cents),
    legalPlan: r.legal_plan_json
      ? JSON.parse(String(r.legal_plan_json))
      : undefined,
    clientNextSteps: r.client_next_steps_json
      ? (JSON.parse(String(r.client_next_steps_json)) as ClientNextStep[])
      : undefined,
    clientRole: parseClientRole(r.client_role_json),
    opposingPartyAssessment: parseOpposingPartyAssessment(r.opposing_party_json),
    ownerUserId: r.owner_user_id ? String(r.owner_user_id) : undefined,
    isSample: Boolean(r.is_sample),
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  };
}

function mapDocumentRow(r: Record<string, unknown>): UploadedDocument {
  return {
    id: String(r.id),
    matterId: String(r.matter_id),
    filename: String(r.filename),
    relativePath: r.relative_path ? String(r.relative_path) : undefined,
    mimeType: String(r.mime_type),
    sizeBytes: Number(r.size_bytes),
    sha256: String(r.sha256),
    docKind: String(r.doc_kind) as UploadedDocument["docKind"],
    ingestionStatus: String(r.ingestion_status) as UploadedDocument["ingestionStatus"],
    statusNote: r.status_note ? String(r.status_note) : undefined,
    duplicateOfDocId: r.duplicate_of_doc_id ? String(r.duplicate_of_doc_id) : undefined,
    pageCount: Number(r.page_count),
    unreadablePages: r.unreadable_pages_json
      ? (JSON.parse(String(r.unreadable_pages_json)) as number[])
      : undefined,
    ocrPages: r.ocr_pages_json
      ? (JSON.parse(String(r.ocr_pages_json)) as number[])
      : undefined,
    originalPath: r.original_path ? String(r.original_path) : undefined,
    storagePath: String(r.storage_path),
    uploadedAt: String(r.uploaded_at),
    description: r.description ? String(r.description) : undefined,
    replacesDocumentId: r.replaces_document_id
      ? String(r.replaces_document_id)
      : undefined,
  };
}

function mapPageRow(r: Record<string, unknown>): DocumentPage {
  return {
    id: String(r.id),
    documentId: String(r.document_id),
    pageNumber: Number(r.page_number),
    textContent: String(r.text_content),
    readabilityStatus: r.readability_status
      ? (String(r.readability_status) as DocumentPage["readabilityStatus"])
      : undefined,
    uncertainSegments: r.uncertain_segments_json
      ? JSON.parse(String(r.uncertain_segments_json))
      : undefined,
    emailMeta: r.email_meta_json ? JSON.parse(String(r.email_meta_json)) : undefined,
  };
}

function mapFactRow(r: Record<string, unknown>): ExtractedFact {
  return {
    id: String(r.id),
    matterId: String(r.matter_id),
    category: String(r.category) as ExtractedFact["category"],
    elementKey: r.element_key ? (String(r.element_key) as ExtractedFact["elementKey"]) : undefined,
    title: String(r.title),
    summary: String(r.summary),
    eventDate: r.event_date ? String(r.event_date) : undefined,
    amountCents:
      r.amount_cents === null || r.amount_cents === undefined ? undefined : Number(r.amount_cents),
    sourceType: String(r.source_type) as ExtractedFact["sourceType"],
    verificationStatus: String(r.verification_status) as VerificationStatus,
    anchor: r.anchor_json ? JSON.parse(String(r.anchor_json)) : undefined,
    attorneyNote: r.attorney_note ? String(r.attorney_note) : undefined,
    createdAt: String(r.created_at),
  };
}

export function computeTrustMetrics(
  documents: UploadedDocument[],
  facts: ExtractedFact[],
  contradictions: ContradictionFlag[],
  questions: ClarificationQuestion[]
): TrustMetrics {
  const coverage: CoverageSummary = {
    totalFiles: documents.length,
    parsedOk: documents.filter((d) => d.ingestionStatus === "parsed_ok").length,
    ocrCompleted: documents.filter((d) => d.ingestionStatus === "ocr_completed").length,
    pendingAiScan: documents.filter((d) => d.ingestionStatus === "pending_ai_scan").length,
    ocrNeeded: documents.filter((d) => d.ingestionStatus === "ocr_needed").length,
    duplicates: documents.filter((d) => d.ingestionStatus === "duplicate").length,
    unreadableOrUnsupported: documents.filter(
      (d) =>
        d.ingestionStatus === "corrupt_unreadable" ||
        d.ingestionStatus === "unsupported" ||
        d.ingestionStatus === "ai_scan_failed"
    ).length,
  };

  const docClaimFacts = facts.filter((f) => f.sourceType !== "client_narrative");
  const verifiedQuoteFacts = facts.filter(
    (f) =>
      (f.verificationStatus === "verified_quote" ||
        f.verificationStatus === "attorney_approved") &&
      f.anchor &&
      f.anchor.matchConfidence !== "none"
  ).length;
  const attorneyApprovedFacts = facts.filter(
    (f) => f.verificationStatus === "attorney_approved"
  ).length;
  const attorneyRejectedFacts = facts.filter(
    (f) => f.verificationStatus === "attorney_rejected"
  ).length;
  const unverifiedInferenceFacts = facts.filter(
    (f) => f.verificationStatus === "unverified_inference"
  ).length;
  const uncertainScanFacts = facts.filter(
    (f) => f.verificationStatus === "uncertain_scan_quote"
  ).length;
  const clientClaimFacts = facts.filter(
    (f) => f.sourceType === "client_narrative"
  ).length;

  const provenancePassRate =
    docClaimFacts.length === 0
      ? 100
      : Math.round(
          ((docClaimFacts.length - unverifiedInferenceFacts - uncertainScanFacts) /
            docClaimFacts.length) *
            100
        );

  return {
    coverage,
    totalFacts: facts.length,
    verifiedQuoteFacts,
    attorneyApprovedFacts,
    attorneyRejectedFacts,
    unverifiedInferenceFacts,
    clientClaimFacts,
    provenancePassRate,
    unresolvedContradictions: contradictions.filter((c) => !c.resolved).length,
    pendingClarifications: questions.filter((q) => q.status === "pending").length,
    totalClarifications: questions.length,
  };
}

export async function createMatter(input: Matter): Promise<Matter> {
  const db = await getDb();
  const titleSource =
    input.titleSource ?? (isPlaceholderTitle(input.title) ? "auto" : "user");
  const matter: Matter = {
    ...input,
    titleSource,
    title: titleSource === "auto" ? caseTitle(input) : input.title,
  };
  await db.run(
    `INSERT INTO matters (
      id, title, client_name, client_email, opposing_party, opposing_aliases_json,
      jurisdiction, dispute_type, claimed_amount_cents, hard_deadline_date, hard_deadline_reason,
      client_summary, stage, urgency, conflict_status, conflict_notes,
      engagement_acknowledged, extraction_provider, governing_law, venue_or_arbitration,
      cure_period_days, liability_cap_cents, legal_plan_json, client_next_steps_json, owner_user_id, is_sample, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    matter.id,
    matter.title,
    matter.clientName,
    matter.clientEmail,
    matter.opposingParty,
    JSON.stringify(matter.opposingAliases || []),
    matter.jurisdiction,
    matter.disputeType,
    matter.claimedAmountCents ?? null,
    matter.hardDeadlineDate ?? null,
    matter.hardDeadlineReason ?? null,
    matter.clientSummary,
    matter.stage,
    matter.urgency,
    matter.conflictStatus,
    matter.conflictNotes ?? null,
    matter.engagementAcknowledged ? 1 : 0,
    matter.extractionProvider,
    matter.governingLaw ?? null,
    matter.venueOrArbitration ?? null,
    matter.curePeriodDays ?? null,
    matter.liabilityCapCents ?? null,
    matter.legalPlan ? JSON.stringify(matter.legalPlan) : null,
    matter.clientNextSteps ? JSON.stringify(matter.clientNextSteps) : null,
    matter.ownerUserId ?? null,
    matter.isSample ? 1 : 0,
    matter.createdAt,
    matter.updatedAt
  );
  // Two cases opened at once can pick the same number; the index refuses one.
  let caseNumber: string | undefined;
  for (let attempt = 0; !caseNumber; attempt++) {
    const candidate = await nextCaseNumber(db, matter.createdAt);
    try {
      await db.run(
        "UPDATE matters SET case_number = ?, title_source = ?, docket_number = ?, court_name = ? WHERE id = ?",
        candidate,
        titleSource,
        matter.docketNumber ?? null,
        matter.courtName ?? null,
        matter.id
      );
      caseNumber = candidate;
    } catch (err) {
      if (attempt >= 5) throw err;
    }
  }
  if (matter.ownerUserId) {
    await grantMatterAccess(matter.id, matter.ownerUserId, "owner");
  }
  return { ...matter, caseNumber };
}

export async function getMatter(id: string): Promise<Matter | null> {
  const db = await getDb();
  const row = await db.get("SELECT * FROM matters WHERE id = ?", id);
  return row ? mapMatterRow(row) : null;
}

export async function listMatters(): Promise<Matter[]> {
  const db = await getDb();
  const rows = await db.all("SELECT * FROM matters ORDER BY updated_at DESC");
  return rows.map(mapMatterRow);
}

export async function updateMatterFields(
  id: string,
  patch: Partial<
    Pick<
      Matter,
      | "title"
      | "titleSource"
      | "docketNumber"
      | "courtName"
      | "clientSummary"
      | "opposingParty"
      | "opposingAliases"
      | "opposingPartyAssessment"
      | "stage"
      | "urgency"
      | "conflictStatus"
      | "conflictNotes"
      | "extractionProvider"
      | "governingLaw"
      | "venueOrArbitration"
      | "curePeriodDays"
      | "liabilityCapCents"
      | "legalPlan"
      | "clientNextSteps"
    >
  >
): Promise<Matter | null> {
  const current = await getMatter(id);
  if (!current) return null;
  const next: Matter = {
    ...current,
    ...patch,
    updatedAt: new Date().toISOString(),
  };
  // A name someone chose stays; a generated one follows what is known.
  if (next.titleSource !== "user") next.title = caseTitle(next);
  const db = await getDb();
  await db.run(
    `UPDATE matters SET
      title = ?, title_source = ?, docket_number = ?, court_name = ?, client_summary = ?,
      opposing_party = ?, opposing_aliases_json = ?, opposing_party_json = ?,
      stage = ?, urgency = ?, conflict_status = ?, conflict_notes = ?,
      extraction_provider = ?, governing_law = ?, venue_or_arbitration = ?,
      cure_period_days = ?, liability_cap_cents = ?, legal_plan_json = ?, client_next_steps_json = ?, updated_at = ?
     WHERE id = ?`,
    next.title,
    next.titleSource ?? "auto",
    next.docketNumber ?? null,
    next.courtName ?? null,
    next.clientSummary,
    next.opposingParty,
    JSON.stringify(next.opposingAliases || []),
    next.opposingPartyAssessment ? JSON.stringify(next.opposingPartyAssessment) : null,
    next.stage,
    next.urgency,
    next.conflictStatus,
    next.conflictNotes ?? null,
    next.extractionProvider,
    next.governingLaw ?? null,
    next.venueOrArbitration ?? null,
    next.curePeriodDays ?? null,
    next.liabilityCapCents ?? null,
    next.legalPlan ? JSON.stringify(next.legalPlan) : null,
    next.clientNextSteps ? JSON.stringify(next.clientNextSteps) : null,
    next.updatedAt,
    id
  );
  return next;
}

export async function deleteMatter(id: string): Promise<void> {
  const db = await getDb();
  await db.run("DELETE FROM matters WHERE id = ?", id);
  await deleteMatterFiles(id);
}

export async function findDocumentBySha(
  matterId: string,
  sha256: string
): Promise<UploadedDocument | null> {
  const db = await getDb();
  const row = await db.get(
    "SELECT * FROM documents WHERE matter_id = ? AND sha256 = ? AND ingestion_status != 'duplicate' LIMIT 1",
    matterId,
    sha256
  );
  return row ? mapDocumentRow(row) : null;
}

export async function insertDocumentWithPages(
  doc: UploadedDocument,
  pages: DocumentPage[]
): Promise<void> {
  const db = await getDb();
  const statements: Array<{ sql: string; args?: SqlValue[] }> = [
    {
      sql: `INSERT INTO documents (
        id, matter_id, filename, relative_path, mime_type, size_bytes, sha256,
        doc_kind, ingestion_status, status_note, duplicate_of_doc_id,
        page_count, unreadable_pages_json, ocr_pages_json, original_path, storage_path, uploaded_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [
        doc.id,
        doc.matterId,
        doc.filename,
        doc.relativePath ?? null,
        doc.mimeType,
        doc.sizeBytes,
        doc.sha256,
        doc.docKind,
        doc.ingestionStatus,
        doc.statusNote ?? null,
        doc.duplicateOfDocId ?? null,
        doc.pageCount,
        doc.unreadablePages && doc.unreadablePages.length > 0
          ? JSON.stringify(doc.unreadablePages)
          : null,
        doc.ocrPages && doc.ocrPages.length > 0 ? JSON.stringify(doc.ocrPages) : null,
        doc.originalPath ?? null,
        doc.storagePath,
        doc.uploadedAt,
      ],
    },
  ];

  for (const p of pages) {
    statements.push({
      sql: `INSERT INTO document_pages (id, document_id, page_number, text_content, readability_status, uncertain_segments_json, email_meta_json)
            VALUES (?, ?, ?, ?, ?, ?, ?)`,
      args: [
        p.id,
        p.documentId,
        p.pageNumber,
        p.textContent,
        p.readabilityStatus ?? null,
        p.uncertainSegments && p.uncertainSegments.length > 0
          ? JSON.stringify(p.uncertainSegments)
          : null,
        p.emailMeta ? JSON.stringify(p.emailMeta) : null,
      ],
    });
  }

  await db.batch(statements);
}

function buildInsertPageStatement(
  docId: string,
  p: DocumentPage
): { sql: string; args: SqlValue[] } {
  return {
    sql: `INSERT INTO document_pages (id, document_id, page_number, text_content, readability_status, uncertain_segments_json, email_meta_json)
          VALUES (?, ?, ?, ?, ?, ?, ?)`,
    args: [
      p.id,
      docId,
      p.pageNumber,
      p.textContent,
      p.readabilityStatus ?? null,
      p.uncertainSegments && p.uncertainSegments.length > 0
        ? JSON.stringify(p.uncertainSegments)
        : null,
      p.emailMeta ? JSON.stringify(p.emailMeta) : null,
    ],
  };
}

export async function updateDocumentScanResult(
  docId: string,
  updates: {
    docKind?: UploadedDocument["docKind"];
    ingestionStatus: UploadedDocument["ingestionStatus"];
    statusNote?: string;
    pageCount: number;
    unreadablePages?: number[];
    ocrPages?: number[];
  },
  pages: DocumentPage[]
): Promise<void> {
  const db = await getDb();
  const statements: Array<{ sql: string; args?: SqlValue[] }> = [
    {
      sql: `UPDATE documents SET
         doc_kind = COALESCE(?, doc_kind),
         ingestion_status = ?,
         status_note = ?,
         page_count = ?,
         unreadable_pages_json = ?,
         ocr_pages_json = ?
       WHERE id = ?`,
      args: [
        updates.docKind ?? null,
        updates.ingestionStatus,
        updates.statusNote ?? null,
        updates.pageCount,
        updates.unreadablePages && updates.unreadablePages.length > 0
          ? JSON.stringify(updates.unreadablePages)
          : null,
        updates.ocrPages && updates.ocrPages.length > 0
          ? JSON.stringify(updates.ocrPages)
          : null,
        docId,
      ],
    },
    {
      sql: "DELETE FROM document_pages WHERE document_id = ?",
      args: [docId],
    },
  ];

  for (const p of pages) {
    statements.push(buildInsertPageStatement(docId, p));
  }

  await db.batch(statements);
}

/**
 * Updates document metadata/status while leaving previously checkpointed
 * `document_pages` rows intact (used for mid-PDF resume checkpoints or partial failures).
 */
/** Notes people write about a file. The file itself is never changed. */
export async function updateDocumentDetails(
  matterId: string,
  docId: string,
  details: { description?: string; replacesDocumentId?: string }
): Promise<void> {
  const db = await getDb();
  if (details.description !== undefined) {
    await db.run(
      "UPDATE documents SET description = ? WHERE id = ? AND matter_id = ?",
      details.description || null,
      docId,
      matterId
    );
  }
  if (details.replacesDocumentId) {
    await db.run(
      "UPDATE documents SET replaces_document_id = ? WHERE id = ? AND matter_id = ?",
      details.replacesDocumentId,
      docId,
      matterId
    );
  }
}

export async function updateDocumentStatusOnly(
  docId: string,
  updates: {
    docKind?: UploadedDocument["docKind"];
    ingestionStatus: UploadedDocument["ingestionStatus"];
    statusNote?: string;
    pageCount?: number;
  }
): Promise<void> {
  const db = await getDb();
  await db.run(
    `UPDATE documents SET
       doc_kind = COALESCE(?, doc_kind),
       ingestion_status = ?,
       status_note = ?,
       page_count = COALESCE(?, page_count)
     WHERE id = ?`,
    updates.docKind ?? null,
    updates.ingestionStatus,
    updates.statusNote ?? null,
    updates.pageCount ?? null,
    docId
  );
}

export async function clearDocumentScanPages(
  docId: string,
  pageCount: number = 0
): Promise<void> {
  const db = await getDb();
  await db.batch([
    { sql: "DELETE FROM document_pages WHERE document_id = ?", args: [docId] },
    {
      sql: "UPDATE documents SET page_count = ?, unreadable_pages_json = NULL, ocr_pages_json = NULL WHERE id = ?",
      args: [pageCount, docId],
    },
  ]);
}

/**
 * Persists a single scanned page chunk (replacing any prior rows for those
 * specific page numbers) so large multi-chunk PDFs survive timeouts and resume cleanly.
 */
export async function upsertDocumentPagesChunk(
  docId: string,
  pages: DocumentPage[],
  checkpoint?: {
    docKind?: UploadedDocument["docKind"];
    statusNote?: string;
    pageCount?: number;
  }
): Promise<void> {
  if (pages.length === 0 && !checkpoint) return;
  const db = await getDb();
  const statements: Array<{ sql: string; args?: SqlValue[] }> = [];

  if (checkpoint) {
    statements.push({
      sql: `UPDATE documents SET
         doc_kind = COALESCE(?, doc_kind),
         status_note = COALESCE(?, status_note),
         page_count = COALESCE(?, page_count)
       WHERE id = ?`,
      args: [
        checkpoint.docKind ?? null,
        checkpoint.statusNote ?? null,
        checkpoint.pageCount ?? null,
        docId,
      ],
    });
  }

  for (const p of pages) {
    statements.push({
      sql: "DELETE FROM document_pages WHERE document_id = ? AND page_number = ?",
      args: [docId, p.pageNumber],
    });
    statements.push(buildInsertPageStatement(docId, p));
  }

  await db.batch(statements);
}

export async function listPagesByDocument(
  docId: string
): Promise<DocumentPage[]> {
  const db = await getDb();
  const rows = await db.all(
    "SELECT * FROM document_pages WHERE document_id = ? ORDER BY page_number ASC",
    docId
  );
  return rows.map(mapPageRow);
}

export async function getDocument(
  matterId: string,
  docId: string
): Promise<UploadedDocument | null> {
  const db = await getDb();
  const row = await db.get(
    "SELECT * FROM documents WHERE id = ? AND matter_id = ?",
    docId,
    matterId
  );
  return row ? mapDocumentRow(row) : null;
}

export async function listDocumentsByMatter(
  matterId: string
): Promise<UploadedDocument[]> {
  const db = await getDb();
  const rows = await db.all(
    "SELECT * FROM documents WHERE matter_id = ? ORDER BY uploaded_at ASC",
    matterId
  );
  return rows.map(mapDocumentRow);
}

export async function listPagesByMatter(
  matterId: string
): Promise<Record<string, DocumentPage[]>> {
  const db = await getDb();
  const rows = await db.all(
    `SELECT dp.* FROM document_pages dp
     JOIN documents d ON d.id = dp.document_id
     WHERE d.matter_id = ?
     ORDER BY dp.document_id ASC, dp.page_number ASC`,
    matterId
  );
  const map: Record<string, DocumentPage[]> = {};
  for (const r of rows) {
    const p = mapPageRow(r);
    if (!map[p.documentId]) map[p.documentId] = [];
    map[p.documentId].push(p);
  }
  return map;
}

export async function replaceMatterAnalysis(
  matterId: string,
  facts: ExtractedFact[],
  elements: DisputeElementAssessment[],
  contradictions: ContradictionFlag[],
  questions: ClarificationQuestion[]
): Promise<void> {
  const db = await getDb();
  const statements: Array<{ sql: string; args?: SqlValue[] }> = [
    { sql: "DELETE FROM facts WHERE matter_id = ?", args: [matterId] },
    { sql: "DELETE FROM dispute_elements WHERE matter_id = ?", args: [matterId] },
    { sql: "DELETE FROM contradictions WHERE matter_id = ?", args: [matterId] },
    { sql: "DELETE FROM clarification_questions WHERE matter_id = ?", args: [matterId] },
  ];

  for (const f of facts) {
    statements.push({
      sql: `INSERT INTO facts (
        id, matter_id, category, element_key, title, summary, event_date,
        amount_cents, source_type, verification_status, anchor_json, attorney_note, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [
        f.id,
        f.matterId,
        f.category,
        f.elementKey ?? null,
        f.title,
        f.summary,
        f.eventDate ?? null,
        f.amountCents ?? null,
        f.sourceType,
        f.verificationStatus,
        f.anchor ? JSON.stringify(f.anchor) : null,
        f.attorneyNote ?? null,
        f.createdAt,
      ],
    });
  }

  for (const e of elements) {
    statements.push({
      sql: `INSERT INTO dispute_elements (
        id, matter_id, element_key, label, status, summary, supporting_fact_ids_json, missing_details_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [
        e.id,
        e.matterId,
        e.elementKey,
        e.label,
        e.status,
        e.summary,
        JSON.stringify(e.supportingFactIds),
        JSON.stringify(e.missingDetails),
      ],
    });
  }

  for (const c of contradictions) {
    statements.push({
      sql: `INSERT INTO contradictions (
        id, matter_id, severity, title, description, related_fact_ids_json, resolved
      ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      args: [
        c.id,
        c.matterId,
        c.severity,
        c.title,
        c.description,
        JSON.stringify(c.relatedFactIds),
        c.resolved ? 1 : 0,
      ],
    });
  }

  for (const q of questions) {
    statements.push({
      sql: `INSERT INTO clarification_questions (
        id, matter_id, question, reason, related_fact_id, status, client_answer, answered_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [
        q.id,
        q.matterId,
        q.question,
        q.reason,
        q.relatedFactId ?? null,
        q.status,
        q.clientAnswer ?? null,
        q.answeredAt ?? null,
      ],
    });
  }

  await db.batch(statements);
}

export async function updateFactVerification(
  matterId: string,
  factId: string,
  patch: {
    verificationStatus: VerificationStatus;
    summary?: string;
    attorneyNote?: string;
  }
): Promise<ExtractedFact | null> {
  const db = await getDb();
  const row = await db.get(
    "SELECT * FROM facts WHERE id = ? AND matter_id = ?",
    factId,
    matterId
  );
  if (!row) return null;
  const current = mapFactRow(row);
  const nextSummary = patch.summary !== undefined ? patch.summary : current.summary;
  const nextNote = patch.attorneyNote !== undefined ? patch.attorneyNote : current.attorneyNote;

  await db.run(
    `UPDATE facts SET verification_status = ?, summary = ?, attorney_note = ? WHERE id = ? AND matter_id = ?`,
    patch.verificationStatus,
    nextSummary,
    nextNote ?? null,
    factId,
    matterId
  );

  return {
    ...current,
    verificationStatus: patch.verificationStatus,
    summary: nextSummary,
    attorneyNote: nextNote,
  };
}

export async function insertClarificationQuestion(
  q: ClarificationQuestion
): Promise<void> {
  const db = await getDb();
  await db.run(
    `INSERT INTO clarification_questions (
      id, matter_id, question, reason, related_fact_id, status, client_answer, answered_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    q.id,
    q.matterId,
    q.question,
    q.reason,
    q.relatedFactId ?? null,
    q.status,
    q.clientAnswer ?? null,
    q.answeredAt ?? null
  );
}

export async function answerClarificationQuestion(
  matterId: string,
  questionId: string,
  clientAnswer: string
): Promise<ClarificationQuestion | null> {
  const db = await getDb();
  const row = await db.get(
    "SELECT * FROM clarification_questions WHERE id = ? AND matter_id = ?",
    questionId,
    matterId
  );
  if (!row) return null;
  const answeredAt = new Date().toISOString();
  await db.run(
    `UPDATE clarification_questions SET status = 'answered', client_answer = ?, answered_at = ?
     WHERE id = ? AND matter_id = ?`,
    clientAnswer,
    answeredAt,
    questionId,
    matterId
  );

  return {
    id: String(row.id),
    matterId: String(row.matter_id),
    question: String(row.question),
    reason: String(row.reason),
    relatedFactId: row.related_fact_id ? String(row.related_fact_id) : undefined,
    status: "answered",
    clientAnswer,
    answeredAt,
  };
}

export async function toggleContradictionResolved(
  matterId: string,
  contradictionId: string,
  resolved: boolean
): Promise<boolean> {
  const db = await getDb();
  const result = await db.run(
    `UPDATE contradictions SET resolved = ? WHERE id = ? AND matter_id = ?`,
    resolved ? 1 : 0,
    contradictionId,
    matterId
  );
  return Number(result.changes) > 0;
}

export async function addAuditEvent(
  matterId: string,
  actor: AuditEvent["actor"],
  action: string,
  detail: string
): Promise<AuditEvent> {
  const db = await getDb();
  const ev: AuditEvent = {
    id: crypto.randomUUID(),
    matterId,
    actor,
    action,
    detail,
    createdAt: new Date().toISOString(),
  };
  await db.run(
    `INSERT INTO audit_events (id, matter_id, actor, action, detail, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
    ev.id,
    ev.matterId,
    ev.actor,
    ev.action,
    ev.detail,
    ev.createdAt
  );
  return ev;
}

export async function addStageTiming(
  matterId: string,
  stage: PilotStageTiming["stage"],
  durationMs: number,
  actor: PilotStageTiming["actor"],
  notes?: string
): Promise<PilotStageTiming> {
  const db = await getDb();
  const t: PilotStageTiming = {
    id: crypto.randomUUID(),
    matterId,
    stage,
    durationMs: Math.max(0, Math.round(durationMs)),
    actor,
    notes,
    recordedAt: new Date().toISOString(),
  };
  await db.run(
    `INSERT INTO pilot_stage_timings (id, matter_id, stage, duration_ms, actor, notes, recorded_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    t.id,
    t.matterId,
    t.stage,
    t.durationMs,
    t.actor,
    t.notes ?? null,
    t.recordedAt
  );
  return t;
}

export async function listFactsByMatter(matterId: string): Promise<ExtractedFact[]> {
  const db = await getDb();
  const rows = await db.all(
    "SELECT * FROM facts WHERE matter_id = ? ORDER BY COALESCE(event_date, '9999-99-99') ASC, created_at ASC",
    matterId
  );
  return rows.map(mapFactRow);
}

export async function listContradictionsByMatter(
  matterId: string
): Promise<ContradictionFlag[]> {
  const db = await getDb();
  const rows = await db.all(
    "SELECT * FROM contradictions WHERE matter_id = ?",
    matterId
  );
  return rows.map((r) => ({
    id: String(r.id),
    matterId: String(r.matter_id),
    severity: String(r.severity) as ContradictionFlag["severity"],
    title: String(r.title),
    description: String(r.description),
    relatedFactIds: JSON.parse(String(r.related_fact_ids_json || "[]")),
    resolved: Boolean(r.resolved),
  }));
}

export async function listQuestionsByMatter(
  matterId: string
): Promise<ClarificationQuestion[]> {
  const db = await getDb();
  const rows = await db.all(
    "SELECT * FROM clarification_questions WHERE matter_id = ?",
    matterId
  );
  return rows.map((r) => ({
    id: String(r.id),
    matterId: String(r.matter_id),
    question: String(r.question),
    reason: String(r.reason),
    relatedFactId: r.related_fact_id ? String(r.related_fact_id) : undefined,
    status: String(r.status) as ClarificationQuestion["status"],
    clientAnswer: r.client_answer ? String(r.client_answer) : undefined,
    answeredAt: r.answered_at ? String(r.answered_at) : undefined,
  }));
}

/**
 * Record a pipeline status alert (failure / pending) WITHOUT touching the
 * existing facts, questions or attorney review. Earlier alerts with any of
 * `replaceTitles` are removed first so repeated failures don't pile up.
 */
export async function setSystemAlert(
  flag: ContradictionFlag,
  replaceTitles: string[]
): Promise<void> {
  const db = await getDb();
  const statements: Array<{ sql: string; args?: SqlValue[] }> = [];
  for (const t of new Set([...replaceTitles, flag.title])) {
    statements.push({
      sql: "DELETE FROM contradictions WHERE matter_id = ? AND title = ?",
      args: [flag.matterId, t],
    });
  }
  statements.push({
    sql: `INSERT INTO contradictions (
      id, matter_id, severity, title, description, related_fact_ids_json, resolved
    ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    args: [
      flag.id,
      flag.matterId,
      flag.severity,
      flag.title,
      flag.description,
      JSON.stringify(flag.relatedFactIds),
      flag.resolved ? 1 : 0,
    ],
  });
  await db.batch(statements);
}

/** Remove the AI-generated strategy plan, which clients must not see. */
export function redactMatterForUser(matter: Matter, user: UserAccount): Matter {
  if (user.role === "attorney" || user.role === "staff" || user.role === "admin") {
    return matter;
  }
  if (!matter.legalPlan) return matter;
  const { legalPlan: _omit, ...rest } = matter;
  void _omit;
  return rest;
}

const CLIENT_HIDDEN_AUDIT_ACTIONS = new Set([
  "FACT_ATTORNEY_REJECTED",
  "FACT_ATTORNEY_APPROVED",
  "FACT_NEEDS_CLIENT_CLARIFICATION",
  "CONFLICT_CLEARED_BY_ATTORNEY",
]);

/**
 * Clients see a document once counsel has approved it and shared it. Drafts a
 * client made before drafting moved to the legal team stay theirs to open.
 */
export function isDeliveredToClient(draft: LegalDraft, clientId: string): boolean {
  return (
    draft.visibility !== "attorney_only" &&
    (draft.status === "ready_for_submission" || draft.createdByUserId === clientId)
  );
}

/** The workspace as the given user may see it (clients get redacted work product). */
export async function getMatterWorkspaceForUser(
  matterId: string,
  user: UserAccount
): Promise<MatterWorkspace | null> {
  const ws = await getMatterWorkspace(matterId);
  if (!ws) return null;
  const isStaff =
    user.role === "attorney" || user.role === "staff" || user.role === "admin";
  if (isStaff) {
    return ws;
  }

  return {
    ...ws,
    matter: redactMatterForUser(ws.matter, user),
    facts: ws.facts
      .filter((f) => f.verificationStatus !== "attorney_rejected")
      .map((f) => {
        if (!f.attorneyNote) return f;
        if (f.attorneyNote.startsWith("Client clarification added:")) return f;
        const { attorneyNote: _omitNote, ...rest } = f;
        void _omitNote;
        return rest;
      }),
    auditEvents: ws.auditEvents.filter(
      (ev) => !CLIENT_HIDDEN_AUDIT_ACTIONS.has(ev.action)
    ),
    drafts: (ws.drafts || []).filter((d) => isDeliveredToClient(d, user.id)),
    workItems: (ws.workItems || []).filter((w) => CLIENT_WORK_KINDS.includes(w.kind)),
  };
}

export async function listTimingsByMatter(
  matterId: string
): Promise<PilotStageTiming[]> {
  const db = await getDb();
  const rows = await db.all(
    "SELECT * FROM pilot_stage_timings WHERE matter_id = ? ORDER BY recorded_at ASC",
    matterId
  );
  return rows.map((r) => ({
    id: String(r.id),
    matterId: String(r.matter_id),
    stage: String(r.stage) as PilotStageTiming["stage"],
    durationMs: Number(r.duration_ms),
    actor: String(r.actor) as PilotStageTiming["actor"],
    notes: r.notes ? String(r.notes) : undefined,
    recordedAt: String(r.recorded_at),
  }));
}

const STALE_ANALYSIS_JOB_MS = 90 * 1000;
const ABANDONED_ANALYSIS_JOB_MS = 15 * 60 * 1000;
export const MAX_STALL_RECOVERY_RETRIES = 2;

export async function upsertMatterAnalysisJob(
  matterId: string,
  status: AnalysisJobStatus,
  options?: { resetRetries?: boolean }
): Promise<void> {
  const db = await getDb();
  const now = new Date().toISOString();
  const updateClause = options?.resetRetries
    ? `running = 1,
       phase = excluded.phase,
       started_at = excluded.started_at,
       queued_runs = excluded.queued_runs,
       needs_continuation = excluded.needs_continuation,
       stall_retries = 0,
       last_pending_count = NULL,
       last_scanned_pages = NULL,
       updated_at = excluded.updated_at`
    : `running = 1,
       phase = excluded.phase,
       started_at = excluded.started_at,
       queued_runs = excluded.queued_runs,
       needs_continuation = excluded.needs_continuation,
       updated_at = excluded.updated_at`;

  await db.run(
    `INSERT INTO analysis_jobs (matter_id, running, phase, started_at, queued_runs, needs_continuation, stall_retries, last_pending_count, last_scanned_pages, updated_at)
     SELECT ?, 1, ?, ?, ?, ?, 0, NULL, NULL, ?
     WHERE EXISTS (SELECT 1 FROM matters WHERE id = ?)
     ON CONFLICT (matter_id) DO UPDATE SET ${updateClause}`,
    matterId,
    status.phase,
    status.startedAt,
    status.queuedRuns,
    status.needsContinuation ? 1 : 0,
    now,
    matterId
  );
}

export async function touchMatterAnalysisJob(matterId: string): Promise<void> {
  const db = await getDb();
  await db.run(
    "UPDATE analysis_jobs SET updated_at = ? WHERE matter_id = ? AND running = 1",
    new Date().toISOString(),
    matterId
  );
}

export async function clearMatterAnalysisJob(matterId: string): Promise<void> {
  const db = await getDb();
  await db.run("DELETE FROM analysis_jobs WHERE matter_id = ?", matterId);
}

export async function claimCleanContinuation(matterId: string): Promise<boolean> {
  const db = await getDb();
  const res = await db.run(
    `UPDATE analysis_jobs
     SET updated_at = ?, needs_continuation = 0
     WHERE matter_id = ? AND running = 1 AND needs_continuation = 1`,
    new Date().toISOString(),
    matterId
  );
  return Number(res.changes) > 0;
}

export async function claimStallRecovery(matterId: string): Promise<
  | { action: "resume"; pendingCount: number; stallRetries: number }
  | { action: "abort_stalled" }
  | { action: "skip" }
> {
  const db = await getDb();
  const row = await db.get(
    "SELECT * FROM analysis_jobs WHERE matter_id = ? AND running = 1 LIMIT 1",
    matterId
  );
  if (!row) return { action: "skip" };

  const updatedAtRaw = String(row.updated_at || "");
  const ageMs = Date.now() - Date.parse(updatedAtRaw);
  if (Number.isNaN(ageMs) || ageMs <= STALE_ANALYSIS_JOB_MS || ageMs > ABANDONED_ANALYSIS_JOB_MS) {
    return { action: "skip" };
  }

  const prevRetries = Number(row.stall_retries || 0);
  const prevPending =
    row.last_pending_count === null || row.last_pending_count === undefined
      ? null
      : Number(row.last_pending_count);
  const prevScannedPages =
    row.last_scanned_pages === null || row.last_scanned_pages === undefined
      ? null
      : Number(row.last_scanned_pages);

  const [countRow, pageCountRow] = await Promise.all([
    db.get<{ cnt: number }>(
      "SELECT COUNT(*) AS cnt FROM documents WHERE matter_id = ? AND ingestion_status = 'pending_ai_scan'",
      matterId
    ),
    db.get<{ cnt: number }>(
      `SELECT COUNT(*) AS cnt FROM document_pages dp
       JOIN documents d ON d.id = dp.document_id
       WHERE d.matter_id = ?`,
      matterId
    ),
  ]);
  const pendingCount = Number(countRow?.cnt || 0);
  const scannedPages = Number(pageCountRow?.cnt || 0);

  // Stop auto-retrying if max retries reached without either file-level or chunk-level progress.
  const madeDocProgress = prevPending !== null && pendingCount < prevPending;
  const madePageProgress = prevScannedPages !== null && scannedPages > prevScannedPages;
  const noProgress =
    prevPending !== null && prevRetries >= 1 && !madeDocProgress && !madePageProgress;
  if (prevRetries >= MAX_STALL_RECOVERY_RETRIES || (pendingCount > 0 && noProgress)) {
    const deleted = await db.run(
      "DELETE FROM analysis_jobs WHERE matter_id = ? AND updated_at = ?",
      matterId,
      updatedAtRaw
    );
    return Number(deleted.changes) > 0
      ? { action: "abort_stalled" }
      : { action: "skip" };
  }

  const nextRetries = prevRetries + 1;
  const res = await db.run(
    `UPDATE analysis_jobs
     SET updated_at = ?, needs_continuation = 0, stall_retries = ?, last_pending_count = ?, last_scanned_pages = ?
     WHERE matter_id = ? AND running = 1 AND updated_at = ?`,
    new Date().toISOString(),
    nextRetries,
    pendingCount,
    scannedPages,
    matterId,
    updatedAtRaw
  );
  if (Number(res.changes) === 0) {
    return { action: "skip" };
  }
  return { action: "resume", pendingCount, stallRetries: nextRetries };
}

function mapAnalysisJobRow(
  r: Record<string, unknown>
): AnalysisJobStatus | undefined {
  if (!r.running) return undefined;
  const updatedMs = Date.parse(String(r.updated_at || ""));
  if (Number.isNaN(updatedMs)) return undefined;
  const ageMs = Date.now() - updatedMs;
  if (ageMs > ABANDONED_ANALYSIS_JOB_MS) {
    return undefined;
  }
  if (ageMs > STALE_ANALYSIS_JOB_MS) {
    const stallRetries = Number(r.stall_retries || 0);
    if (stallRetries >= MAX_STALL_RECOVERY_RETRIES) {
      return undefined;
    }
    return {
      running: true,
      phase: "Reading the remaining files...",
      startedAt: String(r.started_at || new Date().toISOString()),
      queuedRuns: Number(r.queued_runs || 0),
      needsContinuation: true,
      stalled: true,
      stallRetries,
    };
  }
  return {
    running: true,
    phase: String(r.phase || "Running AI analysis"),
    startedAt: String(r.started_at || new Date().toISOString()),
    queuedRuns: Number(r.queued_runs || 0),
    ...(r.needs_continuation ? { needsContinuation: true } : {}),
  };
}

export async function getEffectiveMatterAnalysisStatus(
  matterId: string
): Promise<AnalysisJobStatus | undefined> {
  const local = getMatterAnalysisStatus(matterId);
  if (local) return local;
  const db = await getDb();
  const row = await db.get(
    "SELECT * FROM analysis_jobs WHERE matter_id = ? LIMIT 1",
    matterId
  );
  return row ? mapAnalysisJobRow(row) : undefined;
}

async function listActiveAnalysisJobsMap(): Promise<Map<string, AnalysisJobStatus>> {
  const db = await getDb();
  const rows = await db.all("SELECT * FROM analysis_jobs WHERE running = 1");
  const out = new Map<string, AnalysisJobStatus>();
  for (const r of rows) {
    const id = String(r.matter_id);
    const local = getMatterAnalysisStatus(id);
    const status = local ?? mapAnalysisJobRow(r);
    if (status) out.set(id, status);
  }
  return out;
}

export async function getMatterWorkspace(
  matterId: string
): Promise<MatterWorkspace | null> {
  const matter = await getMatter(matterId);
  if (!matter) return null;
  const db = await getDb();

  const [
    documents,
    pagesByDocument,
    facts,
    elementRows,
    contradictions,
    questions,
    auditRows,
    timings,
    deadlines,
    drafts,
    analysisJob,
    timelineEntries,
    clientStatements,
    workItems,
  ] = await Promise.all([
    listDocumentsByMatter(matterId),
    listPagesByMatter(matterId),
    listFactsByMatter(matterId),
    db.all("SELECT * FROM dispute_elements WHERE matter_id = ?", matterId),
    listContradictionsByMatter(matterId),
    listQuestionsByMatter(matterId),
    db.all(
      "SELECT * FROM audit_events WHERE matter_id = ? ORDER BY created_at DESC",
      matterId
    ),
    listTimingsByMatter(matterId),
    listDeadlinesByMatter(matterId),
    listDraftsByMatter(matterId),
    getEffectiveMatterAnalysisStatus(matterId),
    listTimelineEntries(matterId),
    listClientStatements(matterId),
    listWorkItems(matterId),
  ]);

  const elements: DisputeElementAssessment[] = elementRows.map((r) => ({
    id: String(r.id),
    matterId: String(r.matter_id),
    elementKey: String(r.element_key) as DisputeElementAssessment["elementKey"],
    label: String(r.label),
    status: String(r.status) as DisputeElementAssessment["status"],
    summary: String(r.summary),
    supportingFactIds: JSON.parse(String(r.supporting_fact_ids_json || "[]")),
    missingDetails: JSON.parse(String(r.missing_details_json || "[]")),
  }));

  const auditEvents: AuditEvent[] = auditRows.map((r) => ({
    id: String(r.id),
    matterId: String(r.matter_id),
    actor: String(r.actor) as AuditEvent["actor"],
    action: String(r.action),
    detail: String(r.detail),
    createdAt: String(r.created_at),
  }));

  const metrics = computeTrustMetrics(documents, facts, contradictions, questions);

  return {
    matter,
    documents: documents.map(scrubDocument),
    pagesByDocument,
    facts,
    elements,
    contradictions: contradictions.map(scrubRiskFlag),
    questions,
    auditEvents: auditEvents.map(scrubAuditEvent),
    timings,
    deadlines,
    drafts,
    timelineEntries,
    clientStatements,
    workItems,
    metrics,
    analysisJob,
  };
}

function mapDeadlineRow(r: Record<string, unknown>): MatterDeadline {
  return {
    id: String(r.id),
    matterId: String(r.matter_id),
    title: String(r.title),
    dueDate: String(r.due_date),
    kind: String(r.kind) as DeadlineKind,
    priority: String(r.priority || "normal") as MatterDeadline["priority"],
    description: r.description ? String(r.description) : undefined,
    completed: Boolean(r.completed),
    source: String(r.source || "user") as MatterDeadline["source"],
    entryType: r.entry_type
      ? (String(r.entry_type) as DeadlineEntryType)
      : "official",
    suggestionStatus: r.suggestion_status
      ? (String(r.suggestion_status) as DeadlineSuggestionStatus)
      : undefined,
    createdByUserId: r.created_by_user_id ? String(r.created_by_user_id) : undefined,
    attorneyResponseNote: r.attorney_response_note
      ? String(r.attorney_response_note)
      : undefined,
    relatedFactId: r.related_fact_id ? String(r.related_fact_id) : undefined,
    createdAt: String(r.created_at),
  };
}

export async function listDeadlinesByMatter(
  matterId: string
): Promise<MatterDeadline[]> {
  const db = await getDb();
  const rows = await db.all(
    "SELECT * FROM matter_deadlines WHERE matter_id = ? ORDER BY due_date ASC, created_at ASC",
    matterId
  );
  return rows.map(mapDeadlineRow);
}

export async function getDeadlineById(
  matterId: string,
  deadlineId: string
): Promise<MatterDeadline | null> {
  const db = await getDb();
  const row = await db.get(
    "SELECT * FROM matter_deadlines WHERE id = ? AND matter_id = ?",
    deadlineId,
    matterId
  );
  return row ? mapDeadlineRow(row) : null;
}

export async function insertDeadline(d: MatterDeadline): Promise<MatterDeadline> {
  const db = await getDb();
  const entryType = d.entryType ?? "official";
  await db.run(
    `INSERT INTO matter_deadlines (
      id, matter_id, title, due_date, kind, priority, description, completed, source,
      entry_type, suggestion_status, created_by_user_id, attorney_response_note,
      related_fact_id, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    d.id,
    d.matterId,
    d.title,
    d.dueDate,
    d.kind,
    d.priority,
    d.description ?? null,
    d.completed ? 1 : 0,
    d.source,
    entryType,
    d.suggestionStatus ?? null,
    d.createdByUserId ?? null,
    d.attorneyResponseNote ?? null,
    d.relatedFactId ?? null,
    d.createdAt
  );
  return { ...d, entryType };
}

export async function updateDeadline(
  matterId: string,
  deadlineId: string,
  patch: Partial<
    Pick<
      MatterDeadline,
      | "title"
      | "dueDate"
      | "kind"
      | "priority"
      | "description"
      | "completed"
      | "entryType"
      | "suggestionStatus"
      | "attorneyResponseNote"
    >
  >
): Promise<MatterDeadline | null> {
  const db = await getDb();
  const row = await db.get(
    "SELECT * FROM matter_deadlines WHERE id = ? AND matter_id = ?",
    deadlineId,
    matterId
  );
  if (!row) return null;
  const current = mapDeadlineRow(row);
  const next: MatterDeadline = {
    ...current,
    ...patch,
  };
  await db.run(
    `UPDATE matter_deadlines SET
      title = ?, due_date = ?, kind = ?, priority = ?, description = ?, completed = ?,
      entry_type = ?, suggestion_status = ?, attorney_response_note = ?
     WHERE id = ? AND matter_id = ?`,
    next.title,
    next.dueDate,
    next.kind,
    next.priority,
    next.description ?? null,
    next.completed ? 1 : 0,
    next.entryType ?? "official",
    next.suggestionStatus ?? null,
    next.attorneyResponseNote ?? null,
    deadlineId,
    matterId
  );
  return next;
}

export async function deleteDeadline(
  matterId: string,
  deadlineId: string
): Promise<boolean> {
  const db = await getDb();
  const res = await db.run(
    "DELETE FROM matter_deadlines WHERE id = ? AND matter_id = ?",
    deadlineId,
    matterId
  );
  return Number(res.changes) > 0;
}

/**
 * Syncs system-derived deadlines (intake hard deadline & AI-extracted deadline
 * facts) without wiping user-created deadlines or losing completion checkmarks.
 */
export async function syncDerivedDeadlines(
  matter: Matter,
  facts: ExtractedFact[]
): Promise<MatterDeadline[]> {
  const db = await getDb();
  const existing = await listDeadlinesByMatter(matter.id);
  const existingUser = existing.filter((d) => d.source === "user");
  const prevByKey = new Map<string, MatterDeadline>();
  for (const d of existing.filter((x) => x.source !== "user")) {
    prevByKey.set(`${d.source}|${d.dueDate}|${d.title.toLowerCase()}`, d);
  }

  const nextDerived: MatterDeadline[] = [];
  const now = new Date().toISOString();

  if (matter.hardDeadlineDate && /^\d{4}-\d{2}-\d{2}/.test(matter.hardDeadlineDate)) {
    const dueDate = matter.hardDeadlineDate.slice(0, 10);
    const title = matter.hardDeadlineReason?.trim() || "Reported Hard Legal Deadline";
    const prev = prevByKey.get(`intake|${dueDate}|${title.toLowerCase()}`);
    nextDerived.push({
      id: prev?.id ?? crypto.randomUUID(),
      matterId: matter.id,
      title,
      dueDate,
      kind: "hard_deadline",
      priority: matter.urgency === "critical_deadline" ? "critical" : "high",
      description: "Reported during case intake.",
      completed: prev?.completed ?? false,
      source: "intake",
      createdAt: prev?.createdAt ?? now,
    });
  }

  for (const f of facts) {
    if (f.verificationStatus === "attorney_rejected") continue;
    if (!f.eventDate || !/^\d{4}-\d{2}-\d{2}/.test(f.eventDate)) continue;
    if (f.category !== "deadline" && f.category !== "notice") continue;

    const dueDate = f.eventDate.slice(0, 10);
    const kind: DeadlineKind =
      f.category === "deadline" ? "response_due" : "cure_window";
    const prev = prevByKey.get(`ai|${dueDate}|${f.title.toLowerCase()}`);
    nextDerived.push({
      id: prev?.id ?? crypto.randomUUID(),
      matterId: matter.id,
      title: f.title,
      dueDate,
      kind,
      priority: f.category === "deadline" ? "high" : "normal",
      description: f.summary,
      completed: prev?.completed ?? false,
      source: "ai",
      relatedFactId: f.id,
      createdAt: prev?.createdAt ?? now,
    });

    // If a notice date exists and a cure period is known, compute the cure window expiration date.
    if (f.category === "notice" && matter.curePeriodDays && matter.curePeriodDays > 0) {
      const base = new Date(`${dueDate}T00:00:00Z`);
      if (!Number.isNaN(base.getTime())) {
        base.setUTCDate(base.getUTCDate() + matter.curePeriodDays);
        const cureEnd = base.toISOString().slice(0, 10);
        const cureTitle = `${matter.curePeriodDays}-Day Cure Period Ends (${f.title})`;
        const prevCure = prevByKey.get(`ai|${cureEnd}|${cureTitle.toLowerCase()}`);
        nextDerived.push({
          id: prevCure?.id ?? crypto.randomUUID(),
          matterId: matter.id,
          title: cureTitle,
          dueDate: cureEnd,
          kind: "cure_window",
          priority: "critical",
          description: `Calculated ${matter.curePeriodDays} calendar days from ${dueDate}.`,
          completed: prevCure?.completed ?? false,
          source: "ai",
          relatedFactId: f.id,
          createdAt: prevCure?.createdAt ?? now,
        });
      }
    }
  }

  const statements: Array<{ sql: string; args?: SqlValue[] }> = [
    {
      sql: "DELETE FROM matter_deadlines WHERE matter_id = ? AND source != 'user'",
      args: [matter.id],
    },
  ];
  for (const d of nextDerived) {
    statements.push({
      sql: `INSERT INTO matter_deadlines (
        id, matter_id, title, due_date, kind, priority, description, completed, source, entry_type, related_fact_id, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [
        d.id,
        d.matterId,
        d.title,
        d.dueDate,
        d.kind,
        d.priority,
        d.description ?? null,
        d.completed ? 1 : 0,
        d.source,
        "official",
        d.relatedFactId ?? null,
        d.createdAt,
      ],
    });
  }
  await db.batch(statements);

  return [...existingUser, ...nextDerived].sort((a, b) =>
    a.dueDate.localeCompare(b.dueDate)
  );
}

export async function listChatMessages(
  matterId: string,
  userId: string
): Promise<MatterChatMessage[]> {
  const db = await getDb();
  const rows = await db.all(
    "SELECT * FROM matter_chat_messages WHERE matter_id = ? AND user_id = ? ORDER BY created_at ASC",
    matterId,
    userId
  );
  return rows.map((r) => ({
    id: String(r.id),
    matterId: String(r.matter_id),
    userId: String(r.user_id),
    role: String(r.role) as MatterChatMessage["role"],
    content: String(r.content),
    citations: r.citations_json
      ? (JSON.parse(String(r.citations_json)) as SourceQuoteAnchor[])
      : undefined,
    attachments: r.attachments_json
      ? (JSON.parse(String(r.attachments_json)) as MatterChatMessage["attachments"])
      : undefined,
    createdAt: String(r.created_at),
  }));
}

export async function insertChatMessage(
  msg: MatterChatMessage
): Promise<MatterChatMessage> {
  const db = await getDb();
  await db.run(
    `INSERT INTO matter_chat_messages (
       id, matter_id, user_id, role, content, citations_json, attachments_json, created_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    msg.id,
    msg.matterId,
    msg.userId,
    msg.role,
    msg.content,
    msg.citations && msg.citations.length > 0 ? JSON.stringify(msg.citations) : null,
    msg.attachments?.length ? JSON.stringify(msg.attachments) : null,
    msg.createdAt
  );
  return msg;
}

export async function clearChatMessages(
  matterId: string,
  userId: string
): Promise<void> {
  const db = await getDb();
  await db.run(
    "DELETE FROM matter_chat_messages WHERE matter_id = ? AND user_id = ?",
    matterId,
    userId
  );
}

/**
 * Client accounts linked to each matter. The link is the account itself (as
 * matter owner, or through matter_access), never a matching name or email.
 */
async function listLinkedClientsByMatter(): Promise<Map<string, LinkedClient[]>> {
  const db = await getDb();
  const rows = await db.all(
    `SELECT links.matter_id, u.id, u.full_name, u.email
     FROM (
       SELECT id AS matter_id, owner_user_id AS user_id
       FROM matters WHERE owner_user_id IS NOT NULL
       UNION
       SELECT matter_id, user_id
       FROM matter_access WHERE access_role IN ('owner', 'viewer')
     ) links
     JOIN users u ON u.id = links.user_id
     WHERE u.role = 'client'
     ORDER BY u.full_name ASC, u.id ASC`
  );
  const byMatter = new Map<string, LinkedClient[]>();
  for (const r of rows) {
    const matterId = String(r.matter_id);
    const list = byMatter.get(matterId) ?? [];
    list.push({
      id: String(r.id),
      fullName: String(r.full_name),
      email: String(r.email),
    });
    byMatter.set(matterId, list);
  }
  return byMatter;
}

/**
 * A client's account details, or null unless the user and the client share at
 * least one matter. Callers can't tell an unknown client from someone else's.
 */
export async function getClientProfileForUser(
  user: UserAccount,
  clientId: string
): Promise<ClientProfile | null> {
  if (user.role !== "attorney" && user.role !== "staff") return null;
  const db = await getDb();
  const row = await db.get(
    `SELECT u.id, u.full_name, u.email, u.avatar_data_url, u.is_active,
            u.created_at, u.last_login_at
     FROM users u
     WHERE u.id = ? AND u.role = 'client' AND EXISTS (
       SELECT 1 FROM matters m
       WHERE (m.owner_user_id = u.id OR EXISTS (
           SELECT 1 FROM matter_access c
           WHERE c.matter_id = m.id AND c.user_id = u.id
             AND c.access_role IN ('owner', 'viewer')))
         AND (m.owner_user_id = ? OR EXISTS (
           SELECT 1 FROM matter_access a
           WHERE a.matter_id = m.id AND a.user_id = ?))
     )
     LIMIT 1`,
    clientId,
    user.id,
    user.id
  );
  if (!row) return null;
  return {
    id: String(row.id),
    fullName: String(row.full_name),
    email: String(row.email),
    avatarDataUrl: row.avatar_data_url ? String(row.avatar_data_url) : undefined,
    isActive: Number(row.is_active) === 1,
    createdAt: String(row.created_at),
    lastLoginAt: row.last_login_at ? String(row.last_login_at) : undefined,
  };
}

export async function listMatterQueue(
  user?: UserAccount | null
): Promise<MatterQueueItem[]> {
  const seesClients = user?.role === "attorney" || user?.role === "staff";
  const [matters, activeJobs, linkedClients] = await Promise.all([
    listMatters(),
    listActiveAnalysisJobsMap(),
    seesClients ? listLinkedClientsByMatter() : null,
  ]);
  const isAdmin = user?.role === "admin";
  const ownerMap = new Map<string, MatterOwnerSummary>();
  if (isAdmin) {
    const db = await getDb();
    const userRows = await db.all(
      "SELECT id, full_name, email, role, organization FROM users"
    );
    for (const r of userRows) {
      ownerMap.set(String(r.id), {
        id: String(r.id),
        fullName: String(r.full_name),
        email: String(r.email),
        role: String(r.role) as UserRole,
        organization: r.organization ? String(r.organization) : undefined,
      });
    }
  }

  const items: MatterQueueItem[] = [];
  for (const m of matters) {
    if (user && !(await canUserAccessMatter(user, m))) continue;
    // Only what the dashboard shows: no page text, elements or audit trail.
    const [docs, facts, contradictions, questions, timings, deadlines] = await Promise.all([
      listDocumentsByMatter(m.id),
      listFactsByMatter(m.id),
      listContradictionsByMatter(m.id),
      listQuestionsByMatter(m.id),
      listTimingsByMatter(m.id),
      listDeadlinesByMatter(m.id),
    ]);
    const metrics = computeTrustMetrics(docs, facts, contradictions, questions);
    const totalAttorneyReviewMs = timings
      .filter((t) => t.stage === "attorney_review")
      .reduce((acc, t) => acc + t.durationMs, 0);
    const totalPipelineMs = timings
      .filter((t) => t.stage === "ai_pipeline")
      .reduce((acc, t) => acc + t.durationMs, 0);
    const pendingDeadlineSuggestions = deadlines.filter(
      (d) => d.entryType === "client_suggestion" && d.suggestionStatus === "pending_review"
    ).length;
    const activeDeadlines = deadlines.filter(
      (d) =>
        !d.completed &&
        !(d.entryType === "client_suggestion" && d.suggestionStatus === "declined")
    );
    const nextDeadlineDate = activeDeadlines[0]?.dueDate;
    items.push({
      matter: user ? redactMatterForUser(m, user) : m,
      metrics,
      totalAttorneyReviewMs,
      totalPipelineMs,
      pendingDeadlineSuggestions,
      upcomingDeadlines: activeDeadlines.length,
      nextDeadlineDate,
      analysisJob: getMatterAnalysisStatus(m.id) ?? activeJobs.get(m.id),
      ...(isAdmin && m.ownerUserId ? { owner: ownerMap.get(m.ownerUserId) } : {}),
      ...(linkedClients ? { clients: linkedClients.get(m.id) ?? [] } : {}),
    });
  }
  return items;
}

export async function grantMatterAccess(
  matterId: string,
  userId: string,
  accessRole: "owner" | "attorney" | "staff" | "viewer" = "owner"
): Promise<void> {
  const db = await getDb();
  await db.run(
    `INSERT INTO matter_access (matter_id, user_id, access_role, granted_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT (matter_id, user_id) DO UPDATE SET
       access_role = excluded.access_role,
       granted_at = excluded.granted_at`,
    matterId,
    userId,
    accessRole,
    new Date().toISOString()
  );
}

export async function revokeMatterAccess(
  matterId: string,
  userId: string
): Promise<boolean> {
  const db = await getDb();
  const res = await db.run(
    "DELETE FROM matter_access WHERE matter_id = ? AND user_id = ?",
    matterId,
    userId
  );
  return Number(res.changes) > 0;
}

export async function listMatterAccessUsers(matterId: string): Promise<
  Array<{
    userId: string;
    email: string;
    fullName: string;
    role: UserRole;
    accessRole: string;
    grantedAt: string;
  }>
> {
  const db = await getDb();
  const rows = await db.all(
    `SELECT ma.user_id, ma.access_role, ma.granted_at, u.email, u.full_name, u.role
     FROM matter_access ma
     JOIN users u ON u.id = ma.user_id
     WHERE ma.matter_id = ?
     ORDER BY ma.granted_at ASC`,
    matterId
  );
  return rows.map((r) => ({
    userId: String(r.user_id),
    email: String(r.email),
    fullName: String(r.full_name),
    role: String(r.role) as UserRole,
    accessRole: String(r.access_role),
    grantedAt: String(r.granted_at),
  }));
}

export async function canUserAccessMatter(
  user: UserAccount,
  matterOrId: Matter | string
): Promise<boolean> {
  const matter =
    typeof matterOrId === "string" ? await getMatter(matterOrId) : matterOrId;
  if (!matter) return false;

  // Platform admins have full cross-case oversight access (audited at API boundaries).
  if (user.role === "admin") {
    return true;
  }

  // All non-admin accounts (client, attorney, staff) are strictly scoped to
  // matters they own or were explicitly granted access to via matter_access.
  if (matter.ownerUserId && matter.ownerUserId === user.id) {
    return true;
  }
  const db = await getDb();
  const row = await db.get(
    "SELECT 1 FROM matter_access WHERE matter_id = ? AND user_id = ? LIMIT 1",
    matter.id,
    user.id
  );
  return Boolean(row);
}

export async function hasRecentSecurityEvent(params: {
  userId: string;
  eventType: string;
  targetMatterId: string;
  withinMs: number;
}): Promise<boolean> {
  const db = await getDb();
  const cutoff = new Date(Date.now() - params.withinMs).toISOString();
  const row = await db.get(
    `SELECT 1 FROM security_audit_logs
     WHERE user_id = ? AND event_type = ? AND target_matter_id = ? AND created_at >= ?
     LIMIT 1`,
    params.userId,
    params.eventType,
    params.targetMatterId,
    cutoff
  );
  return Boolean(row);
}

export async function updateUserAdminFields(
  userId: string,
  patch: { role?: UserRole; isActive?: boolean }
): Promise<UserAccount | null> {
  const db = await getDb();
  const row = await db.get("SELECT * FROM users WHERE id = ? LIMIT 1", userId);
  if (!row) return null;

  const nextRole = patch.role ?? (String(row.role) as UserRole);
  const nextActive =
    patch.isActive !== undefined ? (patch.isActive ? 1 : 0) : Number(row.is_active);

  await db.run(
    "UPDATE users SET role = ?, is_active = ? WHERE id = ?",
    nextRole,
    nextActive,
    userId
  );

  const updated = await db.get(
    "SELECT * FROM users WHERE id = ? LIMIT 1",
    userId
  );
  return updated ? mapUserRow(updated) : null;
}

export async function logSecurityEvent(params: {
  userId?: string;
  eventType: string;
  targetMatterId?: string;
  targetUserId?: string;
  detail: string;
  previousValue?: string;
  newValue?: string;
  result?: "success" | "denied" | "failed";
}): Promise<SecurityAuditLog> {
  const db = await getDb();
  const entry: SecurityAuditLog = {
    id: crypto.randomUUID(),
    userId: params.userId,
    eventType: params.eventType,
    targetMatterId: params.targetMatterId,
    targetUserId: params.targetUserId,
    detail: params.detail,
    previousValue: params.previousValue,
    newValue: params.newValue,
    result: params.result ?? (/DENIED/.test(params.eventType) ? "denied" : "success"),
    createdAt: new Date().toISOString(),
  };
  await db.run(
    `INSERT INTO security_audit_logs (
       id, user_id, event_type, target_matter_id, detail, created_at,
       target_user_id, previous_value, new_value, result
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    entry.id,
    entry.userId ?? null,
    entry.eventType,
    entry.targetMatterId ?? null,
    entry.detail,
    entry.createdAt,
    entry.targetUserId ?? null,
    entry.previousValue ?? null,
    entry.newValue ?? null,
    entry.result ?? "success"
  );
  return entry;
}

export async function listSecurityLogs(limit = 50): Promise<SecurityAuditLog[]> {
  const db = await getDb();
  const rows = await db.all(
    `SELECT l.*, a.email AS actor_email, t.email AS target_email, m.title AS matter_title
     FROM security_audit_logs l
     LEFT JOIN users a ON a.id = l.user_id
     LEFT JOIN users t ON t.id = l.target_user_id
     LEFT JOIN matters m ON m.id = l.target_matter_id
     ORDER BY l.created_at DESC LIMIT ?`,
    limit
  );
  return rows.map((r) => ({
    id: String(r.id),
    userId: r.user_id ? String(r.user_id) : undefined,
    eventType: String(r.event_type),
    targetMatterId: r.target_matter_id ? String(r.target_matter_id) : undefined,
    targetUserId: r.target_user_id ? String(r.target_user_id) : undefined,
    detail: String(r.detail),
    previousValue: r.previous_value ? String(r.previous_value) : undefined,
    newValue: r.new_value ? String(r.new_value) : undefined,
    result: String(r.result || "success") as SecurityAuditLog["result"],
    actorEmail: r.actor_email ? String(r.actor_email) : undefined,
    targetEmail: r.target_email ? String(r.target_email) : undefined,
    matterTitle: r.matter_title ? String(r.matter_title) : undefined,
    createdAt: String(r.created_at),
  }));
}

export function mapUserRow(r: Record<string, unknown>): UserAccount {
  return {
    id: String(r.id),
    email: String(r.email),
    fullName: String(r.full_name),
    role: String(r.role) as UserRole,
    organization: r.organization ? String(r.organization) : undefined,
    phone: r.phone ? String(r.phone) : undefined,
    address: r.address ? String(r.address) : undefined,
    avatarDataUrl: r.avatar_data_url ? String(r.avatar_data_url) : undefined,
    preferences: r.preferences_json
      ? JSON.parse(String(r.preferences_json))
      : undefined,
    hasPassword:
      Boolean(r.password_hash) && String(r.password_algo || "") !== "oauth-only",
    isActive: Boolean(r.is_active),
    isSuperAdmin: String(r.role) === "admin" && Boolean(r.is_super_admin),
    createdAt: String(r.created_at),
    lastLoginAt: r.last_login_at ? String(r.last_login_at) : undefined,
  };
}

function mapDraftRow(r: Record<string, unknown>): LegalDraft {
  return {
    id: String(r.id),
    matterId: String(r.matter_id),
    taskType: String(r.task_type) as LegalDraftTaskType,
    title: String(r.title),
    formatStyle: String(r.format_style) as LegalDraftFormatStyle,
    metadata: JSON.parse(String(r.metadata_json || "{}")),
    sections: JSON.parse(String(r.sections_json || "[]")),
    citations: JSON.parse(String(r.citations_json || "[]")),
    providerUsed: String(r.provider_used || "deterministic") as ActiveProviderId,
    status: String(r.status || "draft") as LegalDraft["status"],
    createdByUserId: r.created_by_user_id ? String(r.created_by_user_id) : undefined,
    visibility: String(r.visibility || "shared") as LegalDraft["visibility"],
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
    approvedByUserId: r.approved_by_user_id ? String(r.approved_by_user_id) : undefined,
    approvedAt: r.approved_at ? String(r.approved_at) : undefined,
  };
}

export async function listDraftsByMatter(
  matterId: string
): Promise<LegalDraft[]> {
  const db = await getDb();
  const rows = await db.all(
    "SELECT * FROM matter_drafts WHERE matter_id = ? ORDER BY updated_at DESC",
    matterId
  );
  return rows.map(mapDraftRow);
}

export async function getDraft(
  matterId: string,
  draftId: string
): Promise<LegalDraft | null> {
  const db = await getDb();
  const row = await db.get(
    "SELECT * FROM matter_drafts WHERE id = ? AND matter_id = ? LIMIT 1",
    draftId,
    matterId
  );
  return row ? mapDraftRow(row) : null;
}

export async function upsertDraft(draft: LegalDraft): Promise<LegalDraft> {
  const db = await getDb();
  await db.run(
    `INSERT INTO matter_drafts (
      id, matter_id, task_type, title, format_style, metadata_json,
      sections_json, citations_json, provider_used, status,
      created_by_user_id, visibility, created_at, updated_at,
      approved_by_user_id, approved_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      title = excluded.title,
      format_style = excluded.format_style,
      metadata_json = excluded.metadata_json,
      sections_json = excluded.sections_json,
      citations_json = excluded.citations_json,
      status = excluded.status,
      visibility = excluded.visibility,
      approved_by_user_id = excluded.approved_by_user_id,
      approved_at = excluded.approved_at,
      updated_at = excluded.updated_at`,
    draft.id,
    draft.matterId,
    draft.taskType,
    draft.title,
    draft.formatStyle,
    JSON.stringify(draft.metadata),
    JSON.stringify(draft.sections),
    JSON.stringify(draft.citations),
    draft.providerUsed,
    draft.status,
    draft.createdByUserId ?? null,
    draft.visibility,
    draft.createdAt,
    draft.updatedAt,
    draft.approvedByUserId ?? null,
    draft.approvedAt ?? null
  );
  return draft;
}

export async function deleteDraft(
  matterId: string,
  draftId: string
): Promise<boolean> {
  const db = await getDb();
  const res = await db.run(
    "DELETE FROM matter_drafts WHERE id = ? AND matter_id = ?",
    draftId,
    matterId
  );
  return res.changes > 0;
}
