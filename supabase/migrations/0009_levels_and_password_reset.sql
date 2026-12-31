-- The level an administrator gives an account, and links for a forgotten password.
-- Mirrors src/lib/domain/db.ts (SCHEMA_VERSION = 18). Adds only; no existing data changes.

ALTER TABLE users ADD COLUMN IF NOT EXISTS given_level INTEGER;

CREATE TABLE IF NOT EXISTS password_resets (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_password_resets_user ON password_resets(user_id, created_at);
