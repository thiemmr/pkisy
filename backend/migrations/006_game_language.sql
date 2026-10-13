-- Additive PostgreSQL migration. Existing rooms remain Chinese.
BEGIN;
SELECT pg_advisory_xact_lock(74192601);
ALTER TABLE games ADD COLUMN IF NOT EXISTS language VARCHAR(8) NOT NULL DEFAULT 'zh-CN';
COMMIT;
