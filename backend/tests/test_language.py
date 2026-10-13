"""A room's language is authoritative from draft through play and results."""

import copy
from uuid import uuid4

import pytest
from app.ai.designer import GameDesigner
from app.ai.drafts import DraftStore
from app.ai.schemas import safe_content
from app.database import make_engine
from app.evidence_localization import highlight
from app.locales import GAMEPLAY
from app.main import create_app
from app.models import Game, Question
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import sessionmaker
from test_designer import FakeProvider, valid_game


@pytest.mark.parametrize(
    "language,prefix",
    [
        ("en", "Who is most likely"),
        ("ja", "誰が一番"),
        ("ko", "누가 가장"),
    ],
)
def test_generated_game_keeps_selected_language_and_private_questions(
    tmp_path, language, prefix
):
    game_data = copy.deepcopy(valid_game())
    game_data.update(
        {
            "title": {"en": "Friends at Work", "ja": "友達のゲーム", "ko": "친구 게임"}[
                language
            ],
            "description": {
                "en": "A playful game for friends",
                "ja": "友達と遊ぶ楽しいゲーム",
                "ko": "친구들과 즐기는 게임",
            }[language],
            "theme": {"en": "Friendship", "ja": "友達", "ko": "친구"}[language],
        }
    )
    game_data["questions"] = [
        {**q, "content": f"{prefix} {q['order']} friends today?"}
        for q in game_data["questions"]
    ]
    database = make_engine(f"sqlite:///{tmp_path / 'language.db'}")
    factory = sessionmaker(database, expire_on_commit=False)
    provider = FakeProvider([game_data])
    with TestClient(
        create_app(
            database, factory, designer=GameDesigner(provider, DraftStore(factory))
        )
    ) as client:
        generated = client.post(
            "/api/ai/games/generate",
            json={
                "request_id": str(uuid4()),
                "user_prompt": "most_likely for old friends",
                "language": language,
            },
        )
        assert generated.status_code == 200, generated.text
        draft = generated.json()
        assert draft["summary"]["language"] == language
        assert "questions" not in generated.text
        assert provider.calls[0]["language"] == language
        saved = client.post(
            "/api/games",
            json={
                "draft_id": draft["draft_id"],
                "draft_token": draft["draft_token"],
                "creation_token": "a" * 64,
            },
        )
        assert saved.status_code == 201, saved.text
        assert saved.json()["language"] == language
        room = client.post(
            "/api/rooms",
            json={
                "game_id": saved.json()["id"],
                "game_token": "a" * 64,
                "nickname": "Host",
            },
        )
        assert room.status_code == 201, room.text
        assert room.json()["room"]["language"] == language
        assert room.json()["room"]["questions"] == []
        with factory() as db:
            assert db.get(Game, saved.json()["id"]).language == language
            assert all(
                q.content.startswith(prefix) for q in db.scalars(select(Question)).all()
            )
    database.dispose()


@pytest.mark.parametrize("language", ["zh-CN", "en", "ja", "ko"])
def test_classic_room_uses_language_for_all_questions(tmp_path, language):
    database = make_engine(f"sqlite:///{tmp_path / 'classic.db'}")
    factory = sessionmaker(database, expire_on_commit=False)
    with TestClient(create_app(database, factory)) as client:
        created = client.post(
            "/api/rooms",
            json={"title": "Friends", "nickname": "Host", "language": language},
        )
        assert created.status_code == 201, created.text
        room = created.json()["room"]
        assert room["language"] == language
        assert room["gameplay_translations"] == GAMEPLAY["most_likely"]
        assert room["gameplay"] == room["gameplay_translations"][language]
        joined = client.post(
            f"/api/rooms/{room['id']}/participants", json={"nickname": "Guest"}
        )
        assert joined.status_code == 201
        started = client.post(
            f"/api/rooms/{room['id']}/start",
            headers={"Authorization": "Bearer " + created.json()["session_token"]},
        )
        assert started.status_code == 200, started.text
        questions = started.json()["questions"]
        assert len(questions) == 8
        for question in questions:
            content = question["content"]
            assert (
                content.startswith("谁")
                if language == "zh-CN"
                else content.startswith("Who")
                if language == "en"
                else "誰" in content
                if language == "ja"
                else "누가" in content
            )
    database.dispose()


def test_language_rejects_unknown_value(tmp_path):
    database = make_engine(f"sqlite:///{tmp_path / 'invalid.db'}")
    factory = sessionmaker(database, expire_on_commit=False)
    with TestClient(create_app(database, factory)) as client:
        assert (
            client.post(
                "/api/rooms",
                json={"title": "Friends", "nickname": "Host", "language": "fr"},
            ).status_code
            == 422
        )
        assert (
            client.post(
                "/api/ai/games/generate", json={"user_prompt": "test", "language": "fr"}
            ).status_code
            == 422
        )
    database.dispose()


@pytest.mark.parametrize("language", ["en", "ja", "ko"])
def test_public_highlights_are_rendered_from_structured_facts(language):
    facts = {
        "game": {"game_mode": "most_likely"},
        "participants": [
            {"participant_id": "p1", "nickname": "Alice", "total_votes_received": 3}
        ],
        "question_results": [
            {
                "question_id": "q1",
                "question": "Who is most likely to lead?",
                "total_voters": 4,
                "distribution": [{"participant_id": "p1", "votes": 3}],
            }
        ],
    }
    evidence = {
        "id": "f1",
        "kind": "participant",
        "participant_id": "p1",
        "question_id": "q1",
        "text": "3/4 人选择了 Alice。",
    }
    rendered = highlight(facts, evidence, language)
    assert "Alice" in rendered and "3/4" in rendered
    assert rendered != evidence["text"]


def test_knowledge_and_profile_highlights_use_saved_values():
    knowledge = {
        "game": {"game_mode": "knows_me"},
        "participants": [
            {
                "participant_id": "p1",
                "nickname": "Alice",
                "subject_nickname": "Bob",
                "knowledge_of_other": {"correct": 5, "total": 8},
                "categories": {"travel": {"correct": 2, "total": 3}},
            }
        ],
    }
    assert "5/8" in highlight(
        knowledge,
        {"id": "f1", "kind": "knowledge", "participant_id": "p1", "text": "中文"},
        "en",
    )
    assert "2/3" in highlight(
        knowledge,
        {
            "id": "f2",
            "kind": "category",
            "participant_id": "p1",
            "text": "Alice了解Bob的travel领域：2/3。",
        },
        "en",
    )
    profile = {
        "game": {"game_mode": "role_test"},
        "participants": [
            {
                "participant_id": "p1",
                "nickname": "Alice",
                "dimensions": {"ideas": 75},
                "raw_dimensions": {"ideas": 9},
                "relative_ranks": {"ideas": 1},
            }
        ],
        "dimension_definitions": [{"id": "ideas", "name": "Ideas"}],
        "evidence": [{"id": "f1", "kind": "profile", "participant_id": "p1"}],
    }
    assert "75/100" in highlight(
        profile,
        {"id": "f1", "kind": "profile", "participant_id": "p1", "text": "中文"},
        "en",
    )


@pytest.mark.parametrize("value", ["rape", "自殺", "자살"])
def test_basic_safety_exclusions_apply_in_selected_languages(value):
    with pytest.raises(ValueError):
        safe_content(value)
    assert safe_content("grapefruit") == "grapefruit"
