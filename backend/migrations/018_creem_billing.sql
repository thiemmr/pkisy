BEGIN;
SELECT pg_advisory_xact_lock(74192601);
ALTER TABLE billing_purchases ADD COLUMN IF NOT EXISTS provider VARCHAR(16) NOT NULL DEFAULT 'paddle';
ALTER TABLE billing_purchases ADD COLUMN IF NOT EXISTS checkout_url VARCHAR(2048);
ALTER TABLE billing_subscriptions ADD COLUMN IF NOT EXISTS provider VARCHAR(16) NOT NULL DEFAULT 'paddle';
ALTER TABLE billing_subscriptions ADD COLUMN IF NOT EXISTS customer_id VARCHAR(64);
COMMIT;
