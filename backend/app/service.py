import hashlib
import secrets
from contextlib import contextmanager

from fastapi import HTTPException
from sqlalchemy import select, text

from .game_modes import GameContext, registry
from .locales import GAMEPLAY, gameplay
from .models import (
    Game,
    Participant,
    Question,
    Result,
    ResultAnalysis,
    ResultFactsRecord,
    Room,
)


def token_hash(token):
    return hashlib.sha256(token.encode()).hexdigest()


@contextmanager
def transaction(factory):
    with factory() as db:
        try:
            if db.bind.dialect.name == "sqlite":
                db.execute(text("BEGIN IMMEDIATE"))
            yield db
            db.commit()
        except Exception:
            db.rollback()
            raise


def room_for(db, room_id, lock=False):
    query = select(Room).where(Room.id == room_id)
    room = db.scalar(query.with_for_update() if lock else query)
    if not room:
        raise HTTPException(404, "房间不存在，请检查邀请链接")
    return room


def members(db, room_id):
    return list(
        db.scalars(
            select(Participant)
            .where(Participant.room_id == room_id, Participant.status != "LEFT")
            .order_by(Participant.joined_at, Participant.id)
        )
    )


def questions_for(db, room):
    return list(
        db.scalars(
            select(Question)
            .where(Question.game_id == room.game_id)
            .order_by(Question.order)
        )
    )


def authenticate(db, room_id, token):
    p = db.scalar(
        select(Participant).where(
            Participant.room_id == room_id,
            Participant.token_hash == token_hash(token or ""),
            Participant.status != "LEFT",
        )
    )
    if not p:
        raise HTTPException(401, "请先使用昵称加入房间")
    return p


def snapshot(db, room, participant=None):
    context = GameContext.load(db, room)
    game, players, questions = context.game, context.participants, context.questions
    handler = registry.get(game.game_mode)
    low, high = handler.player_limits(game)
    result = {
        "id": room.id,
        "title": game.title,
        "language": game.language,
        "game_mode": game.game_mode,
        "answer_privacy": handler.answer_privacy.snapshot(),
        "description": game.description,
        "source_type": game.source_type,
        "gameplay": gameplay(game.game_mode, game.language),
        "gameplay_translations": GAMEPLAY[game.game_mode],
        "room_code": room.room_code,
        "status": room.status,
        "mode_phase": room.mode_phase,
        "version": room.version,
        "host_participant_id": room.host_participant_id,
        "participants": [
            {
                "id": p.id,
                "nickname": p.nickname,
                "avatar_url": p.avatar_url,
                "is_host": p.is_host,
                "status": p.status,
            }
            for p in players
        ],
        "questions": [handler.question_projection(q, context) for q in questions]
        if room.status not in {"WAITING", "CANCELLED"}
        and (participant or handler.public_questions)
        else [],
        "question_count": len(questions),
        "finished_count": sum(
            handler.is_participant_complete(context, p.id) for p in players
        )
        if room.status != "WAITING"
        else 0,
        "min_participants": low,
        "max_participants": high,
    }
    if participant:
        own = handler.active_answers(context, participant.id)
        result["me"] = {
            "id": participant.id,
            "is_host": participant.is_host,
            "status": participant.status,
            "phase_complete": handler.is_participant_complete(context, participant.id),
            "answers": [
                {
                    "question_id": a.question_id,
                    "target_participant_id": a.target_participant_id,
                    "selected_option_id": a.selected_option_id,
                    "subject_participant_id": a.subject_participant_id,
                    "answer_type": a.answer_type,
                }
                for a in own
            ],
        }
    return result


def create_room(
    db, title, nickname, mode, token, game_id=None, game_token=None, language="zh-CN"
):
    # Serialize identical room-creation retries across PostgreSQL workers.
    if db.bind.dialect.name == "postgresql":
        lock_id = int.from_bytes(
            bytes.fromhex(token_hash(token))[:8], "big", signed=True
        )
        db.execute(text("SELECT pg_advisory_xact_lock(:lock_id)"), {"lock_id": lock_id})
    prior = db.scalar(
        select(Participant).where(Participant.token_hash == token_hash(token))
    )
    if prior:
        existing_room = room_for(db, prior.room_id)
        if game_id and existing_room.game_id != game_id:
            raise HTTPException(409, "此凭证已用于另一间房间")
        return existing_room, prior
    registry.get(mode)
    if game_id:
        game = db.scalar(select(Game).where(Game.id == game_id).with_for_update())
        if not game:
            raise HTTPException(404, "游戏不存在，请重新确认预览")
        if not game.creation_token_hash or not secrets.compare_digest(
            game.creation_token_hash, token_hash(game_token or "")
        ):
            raise HTTPException(403, "没有创建此游戏房间的凭证")
        if db.scalar(select(Room).where(Room.game_id == game.id)):
            raise HTTPException(409, "此游戏已经创建房间，请返回原房间")
    else:
        handler = registry.get(mode)
        if not hasattr(handler, "questions"):
            raise HTTPException(422, "请先在首页生成这个玩法")
        game = Game(title=title, game_mode=mode, language=language)
        db.add(game)
        db.flush()
        db.add_all(
            Question(game_id=game.id, content=content, order=i)
            for i, content in enumerate(handler.questions(language), 1)
        )
    code = secrets.token_hex(4).upper()
    while db.scalar(select(Room).where(Room.room_code == code)):
        code = secrets.token_hex(4).upper()
    room = Room(game_id=game.id, room_code=code)
    db.add(room)
    db.flush()
    host = Participant(
        room_id=room.id, nickname=nickname, is_host=True, token_hash=token_hash(token)
    )
    db.add(host)
    db.flush()
    room.host_participant_id = host.id
    db.flush()
    return room, host


def join_room(db, room, nickname, token):
    prior = db.scalar(
        select(Participant).where(Participant.token_hash == token_hash(token))
    )
    if prior and prior.room_id == room.id and prior.status != "LEFT":
        return prior, False
    if prior:
        raise HTTPException(409, "此参与凭证已使用，请重新加入")
    if room.status != "WAITING":
        raise HTTPException(409, "游戏已开始，暂时不能加入")
    players = members(db, room.id)
    _, high = registry.get(db.get(Game, room.game_id).game_mode).player_limits(
        db.get(Game, room.game_id)
    )
    if len(players) >= high:
        raise HTTPException(409, f"房间已满，最多 {high} 人")
    if any(p.nickname.casefold() == nickname.casefold() for p in players):
        raise HTTPException(409, "这个昵称已有人使用，换一个吧")
    p = Participant(
        room_id=room.id,
        nickname=nickname,
        token_hash=token_hash(token),
        is_host=not players,
    )
    db.add(p)
    db.flush()
    if not players:
        room.host_participant_id = p.id
    room.version += 1
    return p, True


def leave_room(db, room, p):
    if room.host_participant_id == p.id:
        if room.status == "CANCELLED":
            return False
        if room.status not in {"WAITING", "PLAYING"}:
            raise HTTPException(409, "这局已经在结算或已完成，不能再结束游戏")
        # Keep the original host, participants and ownership for history/claim.
        # Cancellation never transfers the creator's room or produces results.
        room.status = "CANCELLED"
        room.version += 1
        return True
    if room.status != "WAITING":
        raise HTTPException(409, "游戏开始后席位已锁定；可以稍后返回继续答题")
    p.status = "LEFT"
    p.is_host = False
    db.flush()
    room.version += 1
    return True


def start_room(db, room, p):
    if p.id != room.host_participant_id:
        raise HTTPException(403, "只有房主可以开始游戏")
    if room.status != "WAITING":
        raise HTTPException(409, "游戏已经开始")
    context = GameContext.load(db, room)
    handler = registry.get(context.game.game_mode)
    handler.validate_start(context)
    room.mode_phase = handler.initial_phase
    room.status = "PLAYING"
    room.version += 1


def submit_answer(db, room, p, question_id=None, target_id=None, payload=None):
    if room.status == "CANCELLED":
        raise HTTPException(409, "房主已结束这局游戏，无法继续答题")
    context = GameContext.load(db, room)
    handler = registry.get(context.game.game_mode)
    answer = payload or {"question_id": question_id, "target_participant_id": target_id}
    answer["participant_id"] = p.id  # Identity always comes from the bearer credential.
    if not handler.submit_answer(context, answer):
        return []
    room.version += 1
    events = ["answer_submitted"]
    if handler.is_participant_complete(context, p.id):
        p.status = "FINISHED"
        events.append(handler.completion_event(context))
    if handler.advance_phase(context):
        room.version += 1
        events.append("mode_phase_changed")
    if handler.is_game_complete(context):
        room.status = "CALCULATING"
        room.version += 1
        events.append("game_calculating")
    db.flush()
    return events


def calculate_room(db, room):
    if room.status != "CALCULATING":
        return False
    context = GameContext.load(db, room)
    game = context.game
    handler = registry.get(game.game_mode)
    data = handler.room_result(handler.calculate_result(context))
    data.update({"room_id": room.id, "title": game.title, "game_mode": game.game_mode})
    result = db.get(Result, room.id)
    if result is None:
        db.add(Result(room_id=room.id, data=data))
    else:
        result.data = data
    facts = handler.build_result_facts(context, data)
    saved_facts = db.get(ResultFactsRecord, room.id)
    if saved_facts is None:
        db.add(
            ResultFactsRecord(
                room_id=room.id,
                facts_version=facts.facts_version,
                data=facts.model_dump(),
            )
        )
    else:
        saved_facts.data = facts.model_dump()
        saved_facts.facts_version = facts.facts_version
    analysis = db.scalar(
        select(ResultAnalysis).where(
            ResultAnalysis.room_id == room.id,
            ResultAnalysis.analysis_version == handler.analysis_version,
        )
    )
    if analysis is None:
        db.add(
            ResultAnalysis(
                room_id=room.id,
                analysis_version=handler.analysis_version,
                status="pending",
            )
        )
    room.status = (
        "FINISHED"
        if analysis and analysis.status in {"completed", "failed"}
        else "ANALYZING"
    )
    room.version += 1
    return True


def prepare_analysis_upgrade(db, room):
    """Explicit regeneration only; never launch new model calls on a result GET."""
    game = db.get(Game, room.game_id)
    handler = registry.get(game.game_mode)
    if game.game_mode != "most_likely" or room.status not in {"ANALYZING", "FINISHED"}:
        return False
    if db.get(Result, room.id) is None or not db.scalar(
        select(ResultAnalysis.id).where(ResultAnalysis.room_id == room.id).limit(1)
    ):
        return False
    context = GameContext.load(db, room)
    statistics = handler.room_result(handler.calculate_result(context))
    facts = handler.build_result_facts(context, statistics)
    record = db.get(ResultFactsRecord, room.id)
    if record is None:
        db.add(
            ResultFactsRecord(
                room_id=room.id,
                facts_version=facts.facts_version,
                data=facts.model_dump(),
            )
        )
    else:
        record.data, record.facts_version = facts.model_dump(), facts.facts_version
    db.add(
        ResultAnalysis(
            room_id=room.id, analysis_version=handler.analysis_version, status="pending"
        )
    )
    room.status = "ANALYZING"
    room.version += 1
    db.flush()
    return True
