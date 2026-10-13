-- Additive PostgreSQL migration; old anonymous ownership remains NULL.

BEGIN;

SELECT pg_advisory_xact_lock(74192601);

CREATE TABLE IF NOT EXISTS users (
	id VARCHAR(36) NOT NULL, 
	google_subject VARCHAR(255) NOT NULL, 
	email VARCHAR(254), 
	nickname VARCHAR(20) NOT NULL, 
	avatar_url VARCHAR(2048), 
	status VARCHAR(16) NOT NULL, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	updated_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	last_login_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	PRIMARY KEY (id), 
	UNIQUE (google_subject)
);

CREATE TABLE IF NOT EXISTS guest_identities (
	id VARCHAR(36) NOT NULL, 
	token_hash VARCHAR(64) NOT NULL, 
	claimed_user_id VARCHAR(36), 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	claimed_at TIMESTAMP WITH TIME ZONE, 
	PRIMARY KEY (id), 
	UNIQUE (token_hash), 
	FOREIGN KEY(claimed_user_id) REFERENCES users (id)
);

CREATE TABLE IF NOT EXISTS auth_sessions (
	id VARCHAR(36) NOT NULL, 
	user_id VARCHAR(36) NOT NULL, 
	token_hash VARCHAR(64) NOT NULL, 
	expires_at INTEGER NOT NULL, 
	revoked_at TIMESTAMP WITH TIME ZONE, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	PRIMARY KEY (id), 
	FOREIGN KEY(user_id) REFERENCES users (id), 
	UNIQUE (token_hash)
);

CREATE INDEX IF NOT EXISTS ix_auth_sessions_expires_at ON auth_sessions (expires_at);

CREATE INDEX IF NOT EXISTS ix_auth_sessions_user_id ON auth_sessions (user_id);

CREATE TABLE IF NOT EXISTS oauth_attempts (
	state_hash VARCHAR(64) NOT NULL, 
	browser_hash VARCHAR(64) NOT NULL, 
	guest_identity_id VARCHAR(36) NOT NULL, 
	nonce VARCHAR(128) NOT NULL, 
	code_verifier VARCHAR(128) NOT NULL, 
	return_to VARCHAR(512) NOT NULL, 
	expires_at INTEGER NOT NULL, 
	consumed_at TIMESTAMP WITH TIME ZONE, 
	PRIMARY KEY (state_hash), 
	FOREIGN KEY(guest_identity_id) REFERENCES guest_identities (id)
);

CREATE TABLE IF NOT EXISTS auth_rate_limits (
	key VARCHAR(64) NOT NULL, 
	window_start INTEGER NOT NULL, 
	count INTEGER NOT NULL, 
	PRIMARY KEY (key)
);

ALTER TABLE games ADD COLUMN IF NOT EXISTS creator_user_id VARCHAR(36) REFERENCES users(id);

CREATE INDEX IF NOT EXISTS ix_games_creator_user_id ON games (creator_user_id);

ALTER TABLE games ADD COLUMN IF NOT EXISTS creator_guest_id VARCHAR(36) REFERENCES guest_identities(id);

CREATE INDEX IF NOT EXISTS ix_games_creator_guest_id ON games (creator_guest_id);

ALTER TABLE rooms ADD COLUMN IF NOT EXISTS creator_user_id VARCHAR(36) REFERENCES users(id);

CREATE INDEX IF NOT EXISTS ix_rooms_creator_user_id ON rooms (creator_user_id);

ALTER TABLE rooms ADD COLUMN IF NOT EXISTS creator_guest_id VARCHAR(36) REFERENCES guest_identities(id);

CREATE INDEX IF NOT EXISTS ix_rooms_creator_guest_id ON rooms (creator_guest_id);

ALTER TABLE participants ADD COLUMN IF NOT EXISTS user_id VARCHAR(36) REFERENCES users(id);

CREATE INDEX IF NOT EXISTS ix_participants_user_id ON participants (user_id);

ALTER TABLE participants ADD COLUMN IF NOT EXISTS guest_identity_id VARCHAR(36) REFERENCES guest_identities(id);

CREATE INDEX IF NOT EXISTS ix_participants_guest_identity_id ON participants (guest_identity_id);

ALTER TABLE participants ADD COLUMN IF NOT EXISTS avatar_url VARCHAR(2048);

COMMIT;
