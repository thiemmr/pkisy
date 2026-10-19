-- Generated from backend/app/models.py

CREATE TABLE users (
	id VARCHAR(36) NOT NULL, 
	google_subject VARCHAR(255), 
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

CREATE TABLE auth_rate_limits (
	key VARCHAR(64) NOT NULL, 
	window_start INTEGER NOT NULL, 
	count INTEGER NOT NULL, 
	PRIMARY KEY (key)
);

CREATE TABLE billing_events (
	id VARCHAR(64) NOT NULL, 
	event_type VARCHAR(64) NOT NULL, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	PRIMARY KEY (id)
);

CREATE TABLE game_drafts (
	id VARCHAR(36) NOT NULL, 
	token_hash VARCHAR(64) NOT NULL, 
	data JSON NOT NULL, 
	avoid_questions JSON NOT NULL, 
	expires_at INTEGER NOT NULL, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	PRIMARY KEY (id)
);

CREATE INDEX ix_game_drafts_expires_at ON game_drafts (expires_at);

CREATE TABLE email_identities (
	email VARCHAR(254) NOT NULL, 
	user_id VARCHAR(36) NOT NULL, 
	password_hash VARCHAR(255),
	verified_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	PRIMARY KEY (email), 
	FOREIGN KEY(user_id) REFERENCES users (id)
);

CREATE INDEX ix_email_identities_user_id ON email_identities (user_id);

CREATE TABLE guest_identities (
	id VARCHAR(36) NOT NULL, 
	token_hash VARCHAR(64) NOT NULL, 
	claimed_user_id VARCHAR(36), 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	claimed_at TIMESTAMP WITH TIME ZONE, 
	PRIMARY KEY (id), 
	UNIQUE (token_hash), 
	FOREIGN KEY(claimed_user_id) REFERENCES users (id)
);

CREATE TABLE auth_sessions (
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

CREATE INDEX ix_auth_sessions_expires_at ON auth_sessions (expires_at);

CREATE INDEX ix_auth_sessions_user_id ON auth_sessions (user_id);

CREATE TABLE billing_subscriptions (
	id VARCHAR(64) NOT NULL, 
	user_id VARCHAR(36) NOT NULL, 
	provider VARCHAR(16) DEFAULT 'paddle' NOT NULL,
	customer_id VARCHAR(64),
	status VARCHAR(24) NOT NULL, 
	period_end INTEGER NOT NULL, 
	cancel_at_period_end BOOLEAN NOT NULL, 
	last_event_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	PRIMARY KEY (id), 
	FOREIGN KEY(user_id) REFERENCES users (id)
);

CREATE INDEX ix_billing_subscriptions_user_id ON billing_subscriptions (user_id);

CREATE TABLE hidden_history_records (
	user_id VARCHAR(36) NOT NULL, 
	section VARCHAR(16) NOT NULL, 
	record_id VARCHAR(36) NOT NULL, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	PRIMARY KEY (user_id, section, record_id), 
	CHECK (section IN ('created','joined','results')), 
	FOREIGN KEY(user_id) REFERENCES users (id)
);

CREATE TABLE email_challenges (
	id VARCHAR(36) NOT NULL, 
	email VARCHAR(254) NOT NULL, 
	guest_identity_id VARCHAR(36) NOT NULL, 
	code_hash VARCHAR(64) NOT NULL, 
	return_to VARCHAR(512) NOT NULL, 
	intent VARCHAR(20) NOT NULL,
	reset_user_id VARCHAR(36) REFERENCES users(id),
	reset_token_hash VARCHAR(64),
	reset_expires_at INTEGER,
	expires_at INTEGER NOT NULL, 
	attempts INTEGER NOT NULL, 
	consumed_at TIMESTAMP WITH TIME ZONE, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	PRIMARY KEY (id), 
	FOREIGN KEY(guest_identity_id) REFERENCES guest_identities (id)
);

CREATE INDEX ix_email_challenges_guest_identity_id ON email_challenges (guest_identity_id);

CREATE INDEX ix_email_challenges_email ON email_challenges (email);

CREATE TABLE oauth_attempts (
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

CREATE TABLE feedback (
	id VARCHAR(36) NOT NULL, 
	user_id VARCHAR(36), 
	guest_identity_id VARCHAR(36) NOT NULL, 
	message VARCHAR(3000) NOT NULL, 
	contact_email VARCHAR(254), 
	page_path VARCHAR(512) NOT NULL, 
	language VARCHAR(8) NOT NULL, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	email_status VARCHAR(16) NOT NULL, 
	email_attempts INTEGER NOT NULL, 
	next_attempt_at INTEGER NOT NULL, 
	email_id VARCHAR(128), 
	sent_at TIMESTAMP WITH TIME ZONE, 
	PRIMARY KEY (id), 
	FOREIGN KEY(user_id) REFERENCES users (id), 
	FOREIGN KEY(guest_identity_id) REFERENCES guest_identities (id)
);

CREATE INDEX ix_feedback_next_attempt_at ON feedback (next_attempt_at);

CREATE TABLE games (
	id VARCHAR(36) NOT NULL, 
	creator_user_id VARCHAR(36), 
	creator_guest_id VARCHAR(36), 
	title VARCHAR(60) NOT NULL, 
	game_mode VARCHAR(40) NOT NULL, 
	language VARCHAR(8) DEFAULT 'zh-CN' NOT NULL, 
	config JSON DEFAULT '{}' NOT NULL, 
	description VARCHAR(280) DEFAULT '' NOT NULL, 
	source_type VARCHAR(16) DEFAULT 'system' NOT NULL, 
	original_prompt VARCHAR(2000), 
	theme VARCHAR(80), 
	relationship VARCHAR(40), 
	tone VARCHAR(16), 
	ai_model VARCHAR(120), 
	generation_version VARCHAR(40), 
	creation_token_hash VARCHAR(64), 
	draft_fingerprint VARCHAR(64), 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	PRIMARY KEY (id), 
	FOREIGN KEY(creator_user_id) REFERENCES users (id), 
	FOREIGN KEY(creator_guest_id) REFERENCES guest_identities (id)
);

CREATE INDEX ix_games_creator_user_id ON games (creator_user_id);

CREATE UNIQUE INDEX uq_games_creation_token_hash ON games (creation_token_hash);

CREATE INDEX ix_games_creator_guest_id ON games (creator_guest_id);

CREATE TABLE billing_wallets (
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

CREATE TABLE billing_purchases (
	id VARCHAR(64) NOT NULL, 
	user_id VARCHAR(36) NOT NULL, 
	kind VARCHAR(16) NOT NULL, 
	provider VARCHAR(16) DEFAULT 'paddle' NOT NULL,
	checkout_url VARCHAR(2048),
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

CREATE INDEX ix_billing_purchases_user_id ON billing_purchases (user_id);

CREATE TABLE questions (
	id VARCHAR(36) NOT NULL, 
	game_id VARCHAR(36) NOT NULL, 
	content VARCHAR(240) NOT NULL, 
	"order" INTEGER NOT NULL, 
	type VARCHAR(24) DEFAULT 'player_vote' NOT NULL, 
	category VARCHAR(40), 
	options JSON DEFAULT '[]' NOT NULL, 
	config JSON DEFAULT '{}' NOT NULL, 
	created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL, 
	PRIMARY KEY (id), 
	UNIQUE (game_id, "order"), 
	FOREIGN KEY(game_id) REFERENCES games (id)
);

CREATE INDEX ix_questions_game_id ON questions (game_id);

CREATE TABLE rooms (
	id VARCHAR(36) NOT NULL, 
	creator_user_id VARCHAR(36), 
	creator_guest_id VARCHAR(36), 
	game_id VARCHAR(36) NOT NULL, 
	room_code VARCHAR(8) NOT NULL, 
	host_participant_id VARCHAR(36), 
	status VARCHAR(16) NOT NULL, 
	mode_phase VARCHAR(24), 
	version INTEGER NOT NULL, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	PRIMARY KEY (id), 
	CONSTRAINT ck_room_status CHECK (status IN ('WAITING','PLAYING','CALCULATING','ANALYZING','FINISHED','CANCELLED')), 
	FOREIGN KEY(creator_user_id) REFERENCES users (id), 
	FOREIGN KEY(creator_guest_id) REFERENCES guest_identities (id), 
	FOREIGN KEY(game_id) REFERENCES games (id), 
	UNIQUE (room_code)
);

CREATE INDEX ix_rooms_creator_guest_id ON rooms (creator_guest_id);

CREATE INDEX ix_rooms_creator_user_id ON rooms (creator_user_id);

CREATE TABLE room_charges (
	room_id VARCHAR(36) NOT NULL, 
	wallet_id VARCHAR(40) NOT NULL, 
	source VARCHAR(16) NOT NULL, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	PRIMARY KEY (room_id), 
	CHECK (source IN ('free', 'pack', 'plus')), 
	FOREIGN KEY(room_id) REFERENCES rooms (id), 
	FOREIGN KEY(wallet_id) REFERENCES billing_wallets (id)
);

CREATE INDEX ix_room_charges_wallet_id ON room_charges (wallet_id);

CREATE TABLE participants (
	id VARCHAR(36) NOT NULL, 
	user_id VARCHAR(36), 
	guest_identity_id VARCHAR(36), 
	avatar_url VARCHAR(2048), 
	room_id VARCHAR(36) NOT NULL, 
	nickname VARCHAR(20) NOT NULL, 
	is_host BOOLEAN NOT NULL, 
	status VARCHAR(16) NOT NULL, 
	token_hash VARCHAR(64) NOT NULL, 
	joined_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	PRIMARY KEY (id), 
	CHECK (status IN ('ACTIVE','FINISHED','LEFT')), 
	FOREIGN KEY(user_id) REFERENCES users (id), 
	FOREIGN KEY(guest_identity_id) REFERENCES guest_identities (id), 
	FOREIGN KEY(room_id) REFERENCES rooms (id), 
	UNIQUE (token_hash)
);

CREATE INDEX ix_participants_guest_identity_id ON participants (guest_identity_id);

CREATE INDEX ix_participants_user_id ON participants (user_id);

CREATE INDEX ix_participants_room_id ON participants (room_id);

CREATE TABLE results (
	room_id VARCHAR(36) NOT NULL, 
	data JSON NOT NULL, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	PRIMARY KEY (room_id), 
	FOREIGN KEY(room_id) REFERENCES rooms (id)
);

CREATE TABLE result_facts (
	room_id VARCHAR(36) NOT NULL, 
	facts_version VARCHAR(40) NOT NULL, 
	data JSON NOT NULL, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	PRIMARY KEY (room_id), 
	FOREIGN KEY(room_id) REFERENCES rooms (id)
);

CREATE TABLE result_analyses (
	id VARCHAR(36) NOT NULL, 
	room_id VARCHAR(36) NOT NULL, 
	analysis_version VARCHAR(40) NOT NULL, 
	model VARCHAR(120), 
	status VARCHAR(16) NOT NULL, 
	group_summary JSON, 
	participant_results JSON, 
	interesting_findings JSON, 
	share_text VARCHAR(240), 
	share_evidence_ids JSON, 
	error_code VARCHAR(40), 
	attempt_count INTEGER NOT NULL, 
	lease_token VARCHAR(36), 
	lease_expires_at INTEGER, 
	input_tokens INTEGER, 
	output_tokens INTEGER, 
	latency_ms INTEGER, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	updated_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	PRIMARY KEY (id), 
	UNIQUE (room_id, analysis_version), 
	CHECK (status IN ('pending','processing','completed','failed')), 
	FOREIGN KEY(room_id) REFERENCES rooms (id)
);

CREATE INDEX ix_result_analyses_room_id ON result_analyses (room_id);

CREATE INDEX ix_result_analyses_status ON result_analyses (status);

CREATE TABLE result_events (
	id VARCHAR(36) NOT NULL, 
	room_id VARCHAR(36) NOT NULL, 
	event_type VARCHAR(32) NOT NULL, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	PRIMARY KEY (id), 
	FOREIGN KEY(room_id) REFERENCES rooms (id)
);

CREATE INDEX ix_result_events_room_id ON result_events (room_id);

CREATE TABLE answers (
	id VARCHAR(36) NOT NULL, 
	room_id VARCHAR(36) NOT NULL, 
	question_id VARCHAR(36) NOT NULL, 
	participant_id VARCHAR(36) NOT NULL, 
	target_participant_id VARCHAR(36), 
	subject_participant_id VARCHAR(36), 
	selected_option_id VARCHAR(16), 
	value_json JSON, 
	answer_type VARCHAR(24) DEFAULT 'player_vote' NOT NULL, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	PRIMARY KEY (id), 
	CONSTRAINT uq_answer_submission UNIQUE (room_id, question_id, participant_id, answer_type), 
	FOREIGN KEY(room_id) REFERENCES rooms (id), 
	FOREIGN KEY(question_id) REFERENCES questions (id), 
	FOREIGN KEY(participant_id) REFERENCES participants (id), 
	FOREIGN KEY(target_participant_id) REFERENCES participants (id), 
	FOREIGN KEY(subject_participant_id) REFERENCES participants (id)
);

CREATE INDEX ix_answers_room_id ON answers (room_id);

ALTER TABLE rooms ADD CONSTRAINT fk_room_host FOREIGN KEY(host_participant_id) REFERENCES participants (id);
