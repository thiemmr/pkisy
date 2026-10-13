-- Additive PostgreSQL migration. Local startup uses app/migrations.py.

BEGIN;

SELECT pg_advisory_xact_lock(74192601);

CREATE TABLE IF NOT EXISTS billing_events (
	id VARCHAR(64) NOT NULL, 
	event_type VARCHAR(64) NOT NULL, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS billing_subscriptions (
	id VARCHAR(64) NOT NULL, 
	user_id VARCHAR(36) NOT NULL, 
	status VARCHAR(24) NOT NULL, 
	period_end INTEGER NOT NULL, 
	cancel_at_period_end BOOLEAN NOT NULL, 
	last_event_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	PRIMARY KEY (id), 
	FOREIGN KEY(user_id) REFERENCES users (id)
);

CREATE INDEX IF NOT EXISTS ix_billing_subscriptions_user_id ON billing_subscriptions (user_id);

CREATE TABLE IF NOT EXISTS billing_purchases (
	id VARCHAR(64) NOT NULL, 
	user_id VARCHAR(36) NOT NULL, 
	kind VARCHAR(16) NOT NULL, 
	price_id VARCHAR(64) NOT NULL, 
	transaction_id VARCHAR(64), 
	subscription_id VARCHAR(64), 
	status VARCHAR(16) NOT NULL, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	PRIMARY KEY (id), 
	CHECK (kind IN ('pack', 'plus')), 
	FOREIGN KEY(user_id) REFERENCES users (id), 
	UNIQUE (transaction_id), 
	UNIQUE (subscription_id), 
	FOREIGN KEY(subscription_id) REFERENCES billing_subscriptions (id)
);

CREATE INDEX IF NOT EXISTS ix_billing_purchases_user_id ON billing_purchases (user_id);

CREATE TABLE IF NOT EXISTS billing_wallets (
	id VARCHAR(40) NOT NULL, 
	user_id VARCHAR(36), 
	guest_id VARCHAR(36), 
	free_used INTEGER NOT NULL, 
	paid_balance INTEGER NOT NULL, 
	PRIMARY KEY (id), 
	CHECK (free_used >= 0 AND paid_balance >= 0), 
	CHECK ((user_id IS NULL) <> (guest_id IS NULL)), 
	UNIQUE (user_id), 
	FOREIGN KEY(user_id) REFERENCES users (id), 
	UNIQUE (guest_id), 
	FOREIGN KEY(guest_id) REFERENCES guest_identities (id)
);

CREATE TABLE IF NOT EXISTS room_charges (
	room_id VARCHAR(36) NOT NULL, 
	wallet_id VARCHAR(40) NOT NULL, 
	source VARCHAR(16) NOT NULL, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	PRIMARY KEY (room_id), 
	CHECK (source IN ('free', 'pack', 'plus')), 
	FOREIGN KEY(room_id) REFERENCES rooms (id), 
	FOREIGN KEY(wallet_id) REFERENCES billing_wallets (id)
);

CREATE INDEX IF NOT EXISTS ix_room_charges_wallet_id ON room_charges (wallet_id);

-- Count previously created owned rooms once without charging purchased credits.
INSERT INTO billing_wallets (id, user_id, guest_id, free_used, paid_balance)
SELECT CASE WHEN r.creator_user_id IS NOT NULL THEN 'u:' || r.creator_user_id ELSE 'g:' || r.creator_guest_id END,
       r.creator_user_id, CASE WHEN r.creator_user_id IS NULL THEN r.creator_guest_id END,
       COUNT(*), 0
FROM rooms r LEFT JOIN room_charges c ON c.room_id = r.id
WHERE c.room_id IS NULL AND (r.creator_user_id IS NOT NULL OR r.creator_guest_id IS NOT NULL)
GROUP BY 1, 2, 3
ON CONFLICT (id) DO UPDATE SET free_used = billing_wallets.free_used + EXCLUDED.free_used;

INSERT INTO room_charges (room_id, wallet_id, source, created_at)
SELECT r.id, CASE WHEN r.creator_user_id IS NOT NULL THEN 'u:' || r.creator_user_id ELSE 'g:' || r.creator_guest_id END,
       'free', CURRENT_TIMESTAMP
FROM rooms r LEFT JOIN room_charges c ON c.room_id = r.id
WHERE c.room_id IS NULL AND (r.creator_user_id IS NOT NULL OR r.creator_guest_id IS NOT NULL);
COMMIT;
