-- PostgreSQL upgrade from stage 3. Local SQLite uses app/migrations.py instead.
-- Startup performs this upgrade idempotently under an advisory lock.
BEGIN;
SELECT pg_advisory_xact_lock(74192601);
ALTER TABLE games ADD COLUMN IF NOT EXISTS config JSON NOT NULL DEFAULT '{}';
ALTER TABLE rooms ADD COLUMN IF NOT EXISTS mode_phase VARCHAR(24);
UPDATE rooms SET mode_phase = 'ANSWERING' WHERE status <> 'WAITING' AND mode_phase IS NULL;
ALTER TABLE questions ADD COLUMN IF NOT EXISTS type VARCHAR(24) NOT NULL DEFAULT 'player_vote';
ALTER TABLE questions ADD COLUMN IF NOT EXISTS category VARCHAR(40);
ALTER TABLE questions ADD COLUMN IF NOT EXISTS options JSON NOT NULL DEFAULT '[]';
ALTER TABLE questions ADD COLUMN IF NOT EXISTS config JSON NOT NULL DEFAULT '{}';
ALTER TABLE questions ADD COLUMN IF NOT EXISTS created_at TIMESTAMP WITH TIME ZONE;
UPDATE questions SET created_at = games.created_at FROM games WHERE questions.game_id = games.id AND questions.created_at IS NULL;
ALTER TABLE questions ALTER COLUMN created_at SET NOT NULL;
ALTER TABLE questions ALTER COLUMN created_at SET DEFAULT CURRENT_TIMESTAMP;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema=current_schema() AND table_name='answers' AND column_name='voter_participant_id') THEN
    ALTER TABLE answers DROP CONSTRAINT IF EXISTS uq_answer_vote;
    ALTER TABLE answers RENAME COLUMN voter_participant_id TO participant_id;
  END IF;
END $$;
ALTER TABLE answers ALTER COLUMN target_participant_id DROP NOT NULL;
ALTER TABLE answers ADD COLUMN IF NOT EXISTS subject_participant_id VARCHAR(36) REFERENCES participants(id);
ALTER TABLE answers ADD COLUMN IF NOT EXISTS selected_option_id VARCHAR(16);
ALTER TABLE answers ADD COLUMN IF NOT EXISTS value_json JSON;
ALTER TABLE answers ADD COLUMN IF NOT EXISTS answer_type VARCHAR(24) NOT NULL DEFAULT 'player_vote';
CREATE UNIQUE INDEX IF NOT EXISTS uq_answer_submission ON answers(room_id,question_id,participant_id,answer_type);
COMMIT;
