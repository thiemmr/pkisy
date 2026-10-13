BEGIN;
SELECT pg_advisory_xact_lock(74192601);
CREATE TABLE IF NOT EXISTS hidden_history_records (
    user_id VARCHAR(36) NOT NULL REFERENCES users(id),
    section VARCHAR(16) NOT NULL CHECK (section IN ('created','joined','results')),
    record_id VARCHAR(36) NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL,
    PRIMARY KEY (user_id, section, record_id)
);
COMMIT;
