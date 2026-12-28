-- Case names and court details, client contributions, tasks, messages, support,
-- billing, reminders and an append-only audit log.
-- Mirrors src/lib/domain/db.ts (SCHEMA_VERSION = 13). Adds only; no existing data changes.
-- The app fills in missing case numbers the first time it starts on this version.

ALTER TABLE matters ADD COLUMN IF NOT EXISTS case_number TEXT;
ALTER TABLE matters ADD COLUMN IF NOT EXISTS docket_number TEXT;
ALTER TABLE matters ADD COLUMN IF NOT EXISTS court_name TEXT;
ALTER TABLE matters ADD COLUMN IF NOT EXISTS title_source TEXT NOT NULL DEFAULT 'auto';
ALTER TABLE documents ADD COLUMN IF NOT EXISTS description TEXT;
ALTER TABLE documents ADD COLUMN IF NOT EXISTS replaces_document_id TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS is_super_admin INTEGER NOT NULL DEFAULT 0;
ALTER TABLE matter_drafts ADD COLUMN IF NOT EXISTS approved_by_user_id TEXT;
ALTER TABLE matter_drafts ADD COLUMN IF NOT EXISTS approved_at TEXT;
ALTER TABLE security_audit_logs ADD COLUMN IF NOT EXISTS target_user_id TEXT;
ALTER TABLE security_audit_logs ADD COLUMN IF NOT EXISTS previous_value TEXT;
ALTER TABLE security_audit_logs ADD COLUMN IF NOT EXISTS new_value TEXT;
ALTER TABLE security_audit_logs ADD COLUMN IF NOT EXISTS result TEXT NOT NULL DEFAULT 'success';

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

CREATE INDEX IF NOT EXISTS idx_timeline_entries_matter ON timeline_entries(matter_id, event_date);
CREATE INDEX IF NOT EXISTS idx_client_statements_matter ON client_statements(matter_id, created_at);
CREATE INDEX IF NOT EXISTS idx_work_items_matter ON work_items(matter_id, status);
CREATE INDEX IF NOT EXISTS idx_case_messages_matter ON case_messages(matter_id, created_at);
CREATE INDEX IF NOT EXISTS idx_support_requests_status ON support_requests(status, created_at);
CREATE UNIQUE INDEX IF NOT EXISTS idx_matters_case_number ON matters(case_number);

CREATE OR REPLACE FUNCTION security_audit_append_only() RETURNS trigger AS $$
BEGIN RAISE EXCEPTION 'The audit log is append-only'; END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS security_audit_append_only ON security_audit_logs;
CREATE TRIGGER security_audit_append_only
BEFORE UPDATE OR DELETE ON security_audit_logs
FOR EACH ROW EXECUTE FUNCTION security_audit_append_only();
