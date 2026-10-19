-- Admin analytics: additive migration; does not infer historical monetary values.
BEGIN;
SELECT pg_advisory_xact_lock(74192601);
ALTER TABLE billing_purchases ADD COLUMN IF NOT EXISTS completed_at TIMESTAMP WITH TIME ZONE;
ALTER TABLE billing_purchases ADD COLUMN IF NOT EXISTS completed_environment VARCHAR(16);

CREATE TABLE IF NOT EXISTS billing_ledger (
	id VARCHAR(64) NOT NULL, 
	provider VARCHAR(16) NOT NULL, 
	environment VARCHAR(16) NOT NULL, 
	kind VARCHAR(16) NOT NULL, 
	reference VARCHAR(128) NOT NULL, 
	payment_reference VARCHAR(128), 
	purchase_id VARCHAR(64), 
	amount_minor BIGINT, 
	currency VARCHAR(3), 
	occurred_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	PRIMARY KEY (id), 
	CHECK (kind IN ('payment', 'refund')), 
	CHECK (environment IN ('production', 'test')), 
	CHECK (amount_minor IS NULL OR amount_minor >= 0), 
	FOREIGN KEY(purchase_id) REFERENCES billing_purchases (id)
);

CREATE INDEX IF NOT EXISTS ix_billing_ledger_environment_occurred_at ON billing_ledger (environment, occurred_at);

CREATE INDEX IF NOT EXISTS ix_billing_ledger_occurred_at ON billing_ledger (occurred_at);

CREATE INDEX IF NOT EXISTS ix_billing_ledger_payment_reference ON billing_ledger (payment_reference);

CREATE INDEX IF NOT EXISTS ix_billing_ledger_purchase_id ON billing_ledger (purchase_id);

CREATE TABLE IF NOT EXISTS analytics_daily (
	day VARCHAR(10) NOT NULL, 
	data JSON NOT NULL, 
	PRIMARY KEY (day)
);

CREATE TABLE IF NOT EXISTS analytics_state (
	id VARCHAR(32) NOT NULL, 
	started_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	PRIMARY KEY (id)
);

INSERT INTO analytics_state (id, started_at) VALUES ('financial_capture', CURRENT_TIMESTAMP) ON CONFLICT (id) DO NOTHING;

CREATE INDEX IF NOT EXISTS ix_users_created_at ON users (created_at);

CREATE INDEX IF NOT EXISTS ix_games_created_at ON games (created_at);

CREATE INDEX IF NOT EXISTS ix_billing_purchases_completed_at ON billing_purchases (completed_at);

COMMIT;
