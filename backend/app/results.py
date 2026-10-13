"""Result projections: public responses never contain per-voter choices or private AI facts."""

import copy

from sqlalchemy import select

from .analysis_jobs import analysis_for
from .evidence_localization import highlight
from .game_modes import registry
from .models import Game, Result, ResultAnalysis, ResultFactsRecord, Room


def analysis_snapshot(db, room_id, public=False, language="zh-CN"):
    job = analysis_for(db, room_id)
    if not job:
        room = db.get(Room, room_id)
        if (
            room
            and db.get(Game, room.game_id).game_mode == "most_likely"
            and db.scalar(
                select(ResultAnalysis.id)
                .where(ResultAnalysis.room_id == room_id)
                .limit(1)
            )
        ):
            # Old prose may reveal self-votes in any field. Never reuse it.
            return {
                "status": "failed",
                "analysis_version": None,
                "data": None,
                # Public-safe notice; shared pages keep syncing explicit retries.
                "error_code": "privacy_updated",
            }
        return {
            "status": "not_generated",
            "analysis_version": None,
            "data": None,
        }
    room = db.get(Room, room_id)
    handler = registry.get(db.get(Game, room.game_id).game_mode)
    hide_private = public or not handler.answer_privacy.reveal_answers_after_completion
    data = None
    if job.status == "completed":
        facts = db.get(ResultFactsRecord, room_id).data
        catalogue = {e["id"]: e for e in facts["evidence"]}
        people = []
        for p in job.participant_results:
            card = copy.deepcopy(p)
            card["highlights"] = [
                highlight(facts, catalogue[i], language) for i in card["highlights"]
            ]
            if hide_private:
                card.pop("fun_fact", None)
                card.pop("fun_fact_evidence_ids", None)
            people.append(card)
        findings = [
            copy.deepcopy(f)
            for f in job.interesting_findings
            if not hide_private
            or (
                f["type"] != "self_perception"
                and all(not catalogue[i]["private"] for i in f["evidence_ids"])
            )
        ]
        data = {
            "group_summary": job.group_summary,
            "participant_results": people,
            "interesting_findings": findings,
            "share_text": job.share_text,
        }
    return {
        "status": job.status,
        "analysis_version": job.analysis_version,
        "data": data,
        "error_code": job.error_code if not public else None,
    }


def result_snapshot(db, room, public=False):
    result = db.get(Result, room.id)
    if not result:
        return None
    data = copy.deepcopy(result.data)
    data["language"] = db.get(Game, room.game_id).language
    handler = registry.get(db.get(Game, room.game_id).game_mode)
    data = handler.public_result(data) if public else handler.room_result(data)
    data["answer_privacy"] = handler.answer_privacy.snapshot()
    data["analysis"] = analysis_snapshot(db, room.id, public, data["language"])
    data["room_status"] = room.status
    data["public_view"] = public
    return data
