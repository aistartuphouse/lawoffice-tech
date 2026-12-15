-- Add matter_drafts table for submittable legal work-product drafting
-- Mirrors src/lib/domain/db.ts (SCHEMA_VERSION = 9)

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

CREATE INDEX IF NOT EXISTS idx_drafts_matter_updated ON matter_drafts(matter_id, updated_at);
