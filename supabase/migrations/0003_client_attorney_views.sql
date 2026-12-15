-- Add client/attorney view support on matter_deadlines
-- Mirrors src/lib/domain/db.ts (SCHEMA_VERSION = 10)

ALTER TABLE matter_deadlines
  ADD COLUMN IF NOT EXISTS entry_type TEXT NOT NULL DEFAULT 'official',
  ADD COLUMN IF NOT EXISTS suggestion_status TEXT,
  ADD COLUMN IF NOT EXISTS created_by_user_id TEXT,
  ADD COLUMN IF NOT EXISTS attorney_response_note TEXT;
