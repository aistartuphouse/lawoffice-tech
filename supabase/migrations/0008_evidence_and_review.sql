-- Evidence requests, file removal, saved PDFs, draft versions, outgoing mail and
-- billing details.
-- Mirrors src/lib/domain/db.ts (SCHEMA_VERSION = 16). Adds only; no existing data changes.

ALTER TABLE matters ADD COLUMN IF NOT EXISTS likelihood_json TEXT;
ALTER TABLE matters ADD COLUMN IF NOT EXISTS support_user_id TEXT;

ALTER TABLE documents ADD COLUMN IF NOT EXISTS uploaded_by_user_id TEXT;
ALTER TABLE documents ADD COLUMN IF NOT EXISTS removed_at TEXT;
ALTER TABLE documents ADD COLUMN IF NOT EXISTS removed_by_user_id TEXT;

ALTER TABLE users ADD COLUMN IF NOT EXISTS staff_duty TEXT;

ALTER TABLE matter_drafts ADD COLUMN IF NOT EXISTS version INTEGER NOT NULL DEFAULT 1;
ALTER TABLE matter_drafts ADD COLUMN IF NOT EXISTS last_edited_by_user_id TEXT;
ALTER TABLE matter_drafts ADD COLUMN IF NOT EXISTS review_json TEXT;

ALTER TABLE work_items ADD COLUMN IF NOT EXISTS evidence_json TEXT;

ALTER TABLE timeline_entries ADD COLUMN IF NOT EXISTS date_text TEXT;
ALTER TABLE timeline_entries ADD COLUMN IF NOT EXISTS version INTEGER NOT NULL DEFAULT 1;
ALTER TABLE timeline_entries ADD COLUMN IF NOT EXISTS updated_by_user_id TEXT;

ALTER TABLE matter_deadlines ADD COLUMN IF NOT EXISTS confirmed_at TEXT;
ALTER TABLE matter_deadlines ADD COLUMN IF NOT EXISTS confirmed_by_user_id TEXT;
ALTER TABLE matter_deadlines ADD COLUMN IF NOT EXISTS confirmed_by_name TEXT;

ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS payment_status TEXT;
ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS payment_event_at BIGINT NOT NULL DEFAULT 0;
ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS terms_json TEXT;
ALTER TABLE service_requests ADD COLUMN IF NOT EXISTS terms_json TEXT;

ALTER TABLE support_requests ADD COLUMN IF NOT EXISTS delivery_status TEXT NOT NULL DEFAULT 'not_sent';
ALTER TABLE support_requests ADD COLUMN IF NOT EXISTS delivery_error TEXT;

ALTER TABLE matter_chat_messages ADD COLUMN IF NOT EXISTS actions_json TEXT;

CREATE TABLE IF NOT EXISTS request_uploads (
  matter_id TEXT NOT NULL REFERENCES matters(id) ON DELETE CASCADE,
  request_key TEXT NOT NULL,
  document_id TEXT NOT NULL,
  created_by_user_id TEXT,
  created_at TEXT NOT NULL,
  PRIMARY KEY (matter_id, request_key, document_id)
);

CREATE TABLE IF NOT EXISTS case_artifacts (
  matter_id TEXT NOT NULL REFERENCES matters(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  audience TEXT NOT NULL,
  source_version TEXT NOT NULL,
  status TEXT NOT NULL,
  job_id TEXT,
  content_type TEXT,
  content_base64 TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (matter_id, kind, audience)
);

CREATE TABLE IF NOT EXISTS draft_versions (
  draft_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  matter_id TEXT NOT NULL REFERENCES matters(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  sections_json TEXT NOT NULL,
  citations_json TEXT NOT NULL,
  saved_by_user_id TEXT,
  created_at TEXT NOT NULL,
  PRIMARY KEY (draft_id, version)
);

CREATE TABLE IF NOT EXISTS outbound_mail (
  id TEXT PRIMARY KEY,
  purpose TEXT NOT NULL,
  matter_id TEXT,
  user_id TEXT,
  recipient TEXT NOT NULL,
  subject TEXT NOT NULL,
  status TEXT NOT NULL,
  error TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_outbound_mail_matter ON outbound_mail(matter_id, created_at);
-- A case is always read by its id.
CREATE INDEX IF NOT EXISTS idx_documents_matter ON documents(matter_id);
CREATE INDEX IF NOT EXISTS idx_document_pages_document ON document_pages(document_id, page_number);
CREATE INDEX IF NOT EXISTS idx_facts_matter ON facts(matter_id);
CREATE INDEX IF NOT EXISTS idx_dispute_elements_matter ON dispute_elements(matter_id);
CREATE INDEX IF NOT EXISTS idx_contradictions_matter ON contradictions(matter_id);
CREATE INDEX IF NOT EXISTS idx_questions_matter ON clarification_questions(matter_id);
CREATE INDEX IF NOT EXISTS idx_audit_events_matter ON audit_events(matter_id);
CREATE INDEX IF NOT EXISTS idx_stage_timings_matter ON pilot_stage_timings(matter_id);
CREATE INDEX IF NOT EXISTS idx_service_requests_matter ON service_requests(matter_id);
CREATE INDEX IF NOT EXISTS idx_draft_versions_matter ON draft_versions(matter_id);
CREATE INDEX IF NOT EXISTS idx_request_uploads_document ON request_uploads(document_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_work_items_open_document_request
  ON work_items(matter_id, ref_id) WHERE kind = 'document_request' AND status <> 'completed';
