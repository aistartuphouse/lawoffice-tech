-- Add contact details that clients manage in their account settings
-- Mirrors src/lib/domain/db.ts (SCHEMA_VERSION = 12)

ALTER TABLE users ADD COLUMN IF NOT EXISTS phone TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS address TEXT;
