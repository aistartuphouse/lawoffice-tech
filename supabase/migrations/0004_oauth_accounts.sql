-- Add OAuth linked identities and single-use OAuth state tracking
-- Mirrors src/lib/domain/db.ts (SCHEMA_VERSION = 11)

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

CREATE INDEX IF NOT EXISTS idx_oauth_accounts_user_id ON oauth_accounts(user_id);
