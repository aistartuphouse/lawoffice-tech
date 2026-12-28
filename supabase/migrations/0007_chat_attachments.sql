-- Files Steve sends in a conversation.
-- Mirrors src/lib/domain/db.ts (SCHEMA_VERSION = 14). Adds only; no existing data changes.

ALTER TABLE matter_chat_messages ADD COLUMN IF NOT EXISTS attachments_json TEXT;
