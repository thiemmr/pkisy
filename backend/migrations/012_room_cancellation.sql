-- PostgreSQL: permit the terminal status used when a host confirms leaving.
-- Existing room rows, participants, answers, ownership and charges are preserved.
BEGIN;
ALTER TABLE rooms DROP CONSTRAINT IF EXISTS ck_room_status;
ALTER TABLE rooms ADD CONSTRAINT ck_room_status
    CHECK (status IN ('WAITING','PLAYING','CALCULATING','ANALYZING','FINISHED','CANCELLED'));
COMMIT;
