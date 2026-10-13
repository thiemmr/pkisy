BEGIN;
SELECT pg_advisory_xact_lock(74192601);
ALTER TABLE hidden_history_records
    ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMP WITH TIME ZONE;
COMMIT;
