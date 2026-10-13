from fastapi import HTTPException
from sqlalchemy import select, text

from .ai.drafts import DraftError, DraftStore, fingerprint
from .ai.schemas import GameCreateInput, parse_game, stored_question
from .game_modes import registry
from .models import Game, Question
from .service import token_hash


def lock_token(db, token):
    if db.bind.dialect.name == "postgresql":
        lock_id = int.from_bytes(
            bytes.fromhex(token_hash(token))[:8], "big", signed=True
        )
        db.execute(text("SELECT pg_advisory_xact_lock(:lock_id)"), {"lock_id": lock_id})


def save_game(db, body: GameCreateInput):
    lock_token(db, body.creation_token)
    draft_fingerprint = fingerprint(body.draft_id, body.draft_token)
    existing = db.scalar(
        select(Game).where(Game.creation_token_hash == token_hash(body.creation_token))
    )
    if existing:
        if existing.draft_fingerprint != draft_fingerprint:
            raise HTTPException(409, "创建凭证已用于另一份草稿，请重新确认")
        return existing
    try:
        record = DraftStore.get(db, body.draft_id, body.draft_token)
    except DraftError as e:
        raise HTTPException(422, str(e)) from None
    draft = record.data
    content = parse_game(draft["game"])
    content = registry.get(content.game_mode).validate_game(content.model_dump())
    game = Game(
        title=content.title,
        language=draft.get("language", "zh-CN"),
        description=content.description,
        game_mode=content.game_mode,
        config=content.config.model_dump(),
        source_type="ai",
        original_prompt=draft["original_prompt"],
        theme=content.theme,
        relationship=content.relationship,
        tone=content.tone,
        ai_model=draft["ai_model"],
        generation_version=draft["generation_version"],
        creation_token_hash=token_hash(body.creation_token),
        draft_fingerprint=draft_fingerprint,
    )
    db.add(game)
    db.flush()
    db.add_all(
        Question(game_id=game.id, **stored_question(q)) for q in content.questions
    )
    db.flush()
    return game


def game_snapshot(db, game):
    questions = list(
        db.scalars(
            select(Question).where(Question.game_id == game.id).order_by(Question.order)
        )
    )
    return {
        "id": game.id,
        "title": game.title,
        "language": game.language,
        "description": game.description,
        "game_mode": game.game_mode,
        "answer_privacy": registry.get(game.game_mode).answer_privacy.snapshot(),
        "source_type": game.source_type,
        "question_count": len(questions),
    }
