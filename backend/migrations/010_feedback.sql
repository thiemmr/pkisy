-- Additive migration for PostgreSQL; local startup uses migrations.py.
CREATE TABLE IF NOT EXISTS feedback (
    id VARCHAR(36) PRIMARY KEY,
    user_id VARCHAR(36) REFERENCES users(id),
    guest_identity_id VARCHAR(36) NOT NULL REFERENCES guest_identities(id),
    message VARCHAR(3000) NOT NULL,
    contact_email VARCHAR(254),
    page_path VARCHAR(512) NOT NULL,
    language VARCHAR(8) NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    email_status VARCHAR(16) NOT NULL DEFAULT 'PENDING',
    email_attempts INTEGER NOT NULL DEFAULT 0,
    next_attempt_at INTEGER NOT NULL DEFAULT 0,
    email_id VARCHAR(128),
    sent_at TIMESTAMP WITH TIME ZONE
);
CREATE INDEX IF NOT EXISTS ix_feedback_next_attempt_at ON feedback(next_attempt_at);
