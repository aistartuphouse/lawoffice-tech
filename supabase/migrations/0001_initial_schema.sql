-- Justice Amplified — Initial Supabase PostgreSQL Schema
-- Mirrors src/lib/domain/db.ts (SCHEMA_VERSION = 8)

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
  client_role_json TEXT,
  opposing_party_json TEXT,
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

CREATE INDEX IF NOT EXISTS idx_sessions_token_hash ON sessions(token_hash);
CREATE INDEX IF NOT EXISTS idx_deadlines_matter_date ON matter_deadlines(matter_id, due_date);
CREATE INDEX IF NOT EXISTS idx_chat_matter_user ON matter_chat_messages(matter_id, user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_matters_owner_user_id ON matters(owner_user_id);
