-- PostgreSQL migration. Back up your database before applying schema changes.
-- Application startup runs the equivalent idempotent Python migration.
BEGIN;
SELECT pg_advisory_xact_lock(74192601);
ALTER TABLE games ADD COLUMN IF NOT EXISTS description VARCHAR(280) NOT NULL DEFAULT '';
ALTER TABLE games ADD COLUMN IF NOT EXISTS source_type VARCHAR(16) NOT NULL DEFAULT 'system';
ALTER TABLE games ADD COLUMN IF NOT EXISTS original_prompt VARCHAR(2000);
ALTER TABLE games ADD COLUMN IF NOT EXISTS theme VARCHAR(80);
ALTER TABLE games ADD COLUMN IF NOT EXISTS relationship VARCHAR(40);
ALTER TABLE games ADD COLUMN IF NOT EXISTS tone VARCHAR(16);
ALTER TABLE games ADD COLUMN IF NOT EXISTS ai_model VARCHAR(120);
ALTER TABLE games ADD COLUMN IF NOT EXISTS generation_version VARCHAR(40);
ALTER TABLE games ADD COLUMN IF NOT EXISTS creation_token_hash VARCHAR(64);
ALTER TABLE games ADD COLUMN IF NOT EXISTS draft_fingerprint VARCHAR(64);
CREATE UNIQUE INDEX IF NOT EXISTS uq_games_creation_token_hash ON games (creation_token_hash);
COMMIT;
