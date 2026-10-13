"""Persist private, expiring drafts on the server. Public responses contain summaries only."""

import copy
import hashlib
import hmac
import secrets
import time

from sqlalchemy import delete, select, text

from ..game_modes import registry
from ..locales import gameplay
from ..models import GameDraft
from .prompts.game_designer_v1 import VERSION
from .schemas import DraftGame, GameSummary, parse_game

REGENERATION_LIMIT = 3


class DraftError(Exception):
    def __init__(self, message, status=422, code="invalid_draft"):
        super().__init__(message)
        self.status, self.code = status, code


def fingerprint(draft_id, draft_token):
    return hashlib.sha256(f"{draft_id}:{draft_token}".encode()).hexdigest()


class DraftStore:
    def __init__(self, factory):
        self.factory = factory

    @staticmethod
    def get(db, draft_id, draft_token):
        record = db.get(GameDraft, draft_id)
        supplied = hashlib.sha256(draft_token.encode()).hexdigest()
        if record is None or not hmac.compare_digest(record.token_hash, supplied):
            raise DraftError("草稿不存在或凭证无效，请重新生成")
        if record.expires_at <= int(time.time()):
            raise DraftError("这份草稿已过期，请重新生成")
        return record

    @staticmethod
    def budget(db, record):
        root = db.get(GameDraft, record.data.get("regeneration_root_id", record.id))
        if root is None:
            raise DraftError("这份草稿已过期，请重新生成")
        used = len(root.data.get("regeneration_requests", {}))
        return {
            "regeneration_limit": REGENERATION_LIMIT,
            "regenerations_used": used,
            "regenerations_remaining": max(0, REGENERATION_LIMIT - used),
        }

    @classmethod
    def public(cls, db, record, draft_token):
        game = parse_game(record.data["game"])
        handler = registry.get(game.game_mode)
        low, high = handler.player_limits(game)
        return DraftGame(
            draft_id=record.id,
            draft_token=draft_token,
            expires_at=record.expires_at,
            **cls.budget(db, record),
            summary=GameSummary(
                **game.model_dump(
                    exclude={"questions", "theme", "relationship", "config"}
                ),
                gameplay=gameplay(game.game_mode, record.data.get("language", "zh-CN")),
                answer_privacy=handler.answer_privacy.snapshot(),
                min_participants=low,
                max_participants=high,
                language=record.data.get("language", "zh-CN"),
            ),
        )

    def retrieve(self, draft_id, draft_token):
        with self.factory() as db:
            return self.public(db, self.get(db, draft_id, draft_token), draft_token)

    def reserve_regeneration(self, request):
        if not request.previous_draft_id:
            return [], None
        with self.factory() as db, db.begin():
            if db.bind.dialect.name == "sqlite":
                db.execute(text("BEGIN IMMEDIATE"))
            previous = self.get(
                db, request.previous_draft_id, request.previous_draft_token
            )
            root_id = previous.data.get("regeneration_root_id", previous.id)
            root = db.scalar(
                select(GameDraft)
                .where(GameDraft.id == root_id)
                .with_for_update()
                .execution_options(populate_existing=True)
            )
            if root is None:
                raise DraftError("这份草稿已过期，请重新生成")
            data = copy.deepcopy(root.data)
            requests = data.setdefault("regeneration_requests", {})
            request_id = str(request.request_id)
            if request_id in requests:
                raise DraftError(
                    "这次重新生成已提交，请返回游戏概要查看",
                    409,
                    "request_already_submitted",
                )
            if len(requests) >= REGENERATION_LIMIT:
                raise DraftError(
                    "这份游戏的重新生成次数已用完（最多 3 次）",
                    409,
                    "regeneration_limit",
                )
            requests[request_id] = True
            root.data = data
            root.expires_at = max(root.expires_at, int(time.time()) + 7200)
            avoided = list(
                dict.fromkeys(
                    previous.avoid_questions
                    + [q["content"] for q in previous.data["game"]["questions"]]
                )
            )[-120:]
            return avoided, root.id

    def avoided(self, draft_id, draft_token):
        if not draft_id:
            return []
        with self.factory() as db:
            record = self.get(db, draft_id, draft_token)
            return list(
                dict.fromkeys(
                    record.avoid_questions
                    + [q["content"] for q in record.data["game"]["questions"]]
                )
            )[-120:]

    def issue(
        self,
        game,
        prompt,
        model,
        request_id,
        avoid_questions,
        language="zh-CN",
        regeneration_root_id=None,
    ):
        token = secrets.token_urlsafe(32)
        record = GameDraft(
            token_hash=hashlib.sha256(token.encode()).hexdigest(),
            data={
                "game": game.model_dump(),
                "original_prompt": prompt,
                "ai_model": model,
                "generation_version": VERSION
                if game.game_mode == "most_likely"
                else f"{game.game_mode}_designer_v1",
                "request_id": request_id,
                "language": language,
                **(
                    {"regeneration_root_id": regeneration_root_id}
                    if regeneration_root_id
                    else {}
                ),
            },
            avoid_questions=avoid_questions,
            expires_at=int(time.time()) + 7200,
        )
        with self.factory.begin() as db:
            db.execute(
                delete(GameDraft).where(GameDraft.expires_at <= int(time.time()))
            )
            db.add(record)
            db.flush()
            if regeneration_root_id:
                root = db.get(GameDraft, regeneration_root_id)
                if root is None:
                    raise DraftError("这份草稿已过期，请重新生成")
                root.expires_at = max(root.expires_at, record.expires_at)
            return self.public(db, record, token)
