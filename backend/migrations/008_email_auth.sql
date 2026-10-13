BEGIN;

SELECT pg_advisory_xact_lock(74192601);

ALTER TABLE users ALTER COLUMN google_subject DROP NOT NULL;

CREATE TABLE IF NOT EXISTS email_identities (
	email VARCHAR(254) NOT NULL, 
	user_id VARCHAR(36) NOT NULL, 
	verified_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	PRIMARY KEY (email), 
	FOREIGN KEY(user_id) REFERENCES users (id)
);

CREATE INDEX IF NOT EXISTS ix_email_identities_user_id ON email_identities (user_id);

CREATE TABLE IF NOT EXISTS email_challenges (
	id VARCHAR(36) NOT NULL, 
	email VARCHAR(254) NOT NULL, 
	guest_identity_id VARCHAR(36) NOT NULL, 
	code_hash VARCHAR(64) NOT NULL, 
	return_to VARCHAR(512) NOT NULL, 
	expires_at INTEGER NOT NULL, 
	attempts INTEGER NOT NULL, 
	consumed_at TIMESTAMP WITH TIME ZONE, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	PRIMARY KEY (id), 
	FOREIGN KEY(guest_identity_id) REFERENCES guest_identities (id)
);

CREATE INDEX IF NOT EXISTS ix_email_challenges_guest_identity_id ON email_challenges (guest_identity_id);

CREATE INDEX IF NOT EXISTS ix_email_challenges_email ON email_challenges (email);

COMMIT;
