-- PostgreSQL stage 3 migration; existing game/answer/result data remain intact.
BEGIN;
SELECT pg_advisory_xact_lock(74192601);
DO $$
DECLARE c RECORD;
BEGIN
  FOR c IN SELECT conname FROM pg_constraint WHERE conrelid='rooms'::regclass AND contype='c' AND pg_get_constraintdef(oid) LIKE '%status%' LOOP
    EXECUTE format('ALTER TABLE rooms DROP CONSTRAINT %I', c.conname);
  END LOOP;
END $$;
ALTER TABLE rooms ADD CONSTRAINT ck_room_status CHECK (status IN ('WAITING','PLAYING','CALCULATING','ANALYZING','FINISHED'));
CREATE TABLE IF NOT EXISTS result_facts (
	room_id VARCHAR(36) NOT NULL, 
	facts_version VARCHAR(40) NOT NULL, 
	data JSON NOT NULL, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	PRIMARY KEY (room_id), 
	FOREIGN KEY(room_id) REFERENCES rooms (id)
);

CREATE TABLE IF NOT EXISTS result_analyses (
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

CREATE INDEX IF NOT EXISTS ix_result_analyses_status ON result_analyses (status);

CREATE INDEX IF NOT EXISTS ix_result_analyses_room_id ON result_analyses (room_id);

CREATE TABLE IF NOT EXISTS result_events (
	id VARCHAR(36) NOT NULL, 
	room_id VARCHAR(36) NOT NULL, 
	event_type VARCHAR(32) NOT NULL, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	PRIMARY KEY (id), 
	FOREIGN KEY(room_id) REFERENCES rooms (id)
);

CREATE INDEX IF NOT EXISTS ix_result_events_room_id ON result_events (room_id);
COMMIT;
