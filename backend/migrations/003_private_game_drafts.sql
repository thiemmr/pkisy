-- PostgreSQL: temporary server-owned content, no changes to existing game data.
BEGIN;
SELECT pg_advisory_xact_lock(74192601);
CREATE TABLE IF NOT EXISTS game_drafts (
    id VARCHAR(36) PRIMARY KEY,
    token_hash VARCHAR(64) NOT NULL,
    data JSON NOT NULL,
    avoid_questions JSON NOT NULL,
    expires_at INTEGER NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_game_drafts_expires_at ON game_drafts (expires_at);
COMMIT;
