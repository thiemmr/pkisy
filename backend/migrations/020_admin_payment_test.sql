-- Optional manual PostgreSQL migration. Application startup applies this automatically.
BEGIN;
SELECT pg_advisory_xact_lock(74192601);
ALTER TABLE billing_purchases ADD COLUMN IF NOT EXISTS is_admin_test BOOLEAN NOT NULL DEFAULT FALSE;
COMMIT;
