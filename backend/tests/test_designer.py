import asyncio
import copy
import json
import logging
import time
from concurrent.futures import ThreadPoolExecutor
from uuid import uuid4

import httpx
import pytest
from app.ai.designer import DesignerError, GameDesigner
from app.ai.drafts import DraftStore
from app.ai.prompts.game_designer_v1 import VERSION
from app.ai.provider import (
    InvalidStructuredOutput,
    OpenAICompatibleProvider,
    ProviderError,
    ProviderResponse,
)
from app.ai.schemas import GenerationRequest
from app.ai.schemas import MostLikelyGenerationResult as GameGenerationResult
from app.config import AISettings
from app.database import Base, make_engine
from app.main import create_app
from app.migrations import migrate
from app.models import Answer, Game, GameDraft, Question, Room
from fastapi.testclient import TestClient
from pydantic import ValidationError
from sqlalchemy import func, inspect, select, text
from sqlalchemy.orm import sessionmaker


def valid_game(count=8, suffix=""):
    contexts = [
        "凌晨两点宣布创业计划",
        "先印好 CEO 名片",
        "严格计算每一笔预算",
        "做出第一个能用的产品",
        "遇到问题立刻拍板",
        "吃顿饭就认识投资人",
        "其他人放弃后继续坚持",
        "办公室还没租就开始挑沙发",
        "成为团队的气氛担当",
        "主动给朋友分享工作经验",
        "记得庆祝第一个订单",
        "临时改变产品的颜色",
        "把第一次产品发布变成朋友聚会",
        "主动收集第一批用户反馈",
        "带着产品去参加创业比赛",
        "在周末邀请大家试用新功能",
        "想出让人记住的宣传口号",
        "给整个团队准备庆功蛋糕",
        "在客户演示前发现一个小问题",
        "主动安排团队第一次线下见面",
    ]
    return {
        "title": "宿舍创业局" + suffix,
        "description": "看朋友们如何成为创业团队的显眼包",
        "game_mode": "most_likely",
        "theme": "宿舍创业",
        "relationship": "roommates",
        "tone": "funny",
        "question_count": count,
        "questions": [
            {
                "order": i + 1,
                "content": f"谁最可能{contexts[i]}{suffix}？",
                "type": "player_vote",
            }
            for i in range(count)
        ],
        "adaptation_note": None,
    }


class FakeProvider:
    configured = True
    model = "test-model"

    def __init__(self, outputs=None, delay=0):
        self.outputs = outputs or [valid_game()]
        self.calls = []
        self.delay = delay

    async def generate(self, system_prompt, standard_input, schema):
        self.calls.append(copy.deepcopy(standard_input))
        if self.delay:
            await asyncio.sleep(self.delay)
        output = self.outputs[min(len(self.calls) - 1, len(self.outputs) - 1)]
        if isinstance(output, Exception):
            raise output
        return ProviderResponse(copy.deepcopy(output), self.model)


@pytest.fixture
def setup(tmp_path):
    engine = make_engine(f"sqlite:///{tmp_path / 'designer.db'}")
    factory = sessionmaker(engine, expire_on_commit=False)
    provider = FakeProvider()
    designer = GameDesigner(provider, DraftStore(factory))
    with TestClient(create_app(engine, factory, designer=designer)) as client:
        yield client, factory, provider, designer
    engine.dispose()


def draft_for(client, prompt="我们四个舍友，测测谁最可能创业", **extra):
    r = client.post("/api/ai/games/generate", json={"user_prompt": prompt, **extra})
    assert r.status_code == 200, r.text
    return r.json()


def save(client, draft, token="a" * 64):
    return client.post(
        "/api/games",
        json={
            "draft_id": draft["draft_id"],
            "draft_token": draft["draft_token"],
            "creation_token": token,
        },
    )


def test_draft_does_not_write_and_confirm_preserves_provenance(setup):
    client, factory, provider, _ = setup
    prompt = "我们宿舍四个人认识五年了，测测谁最可能创业，要搞笑一点"
    draft = draft_for(client, prompt)
    assert set(draft) == {
        "draft_id",
        "draft_token",
        "expires_at",
        "summary",
        "regeneration_limit",
        "regenerations_used",
        "regenerations_remaining",
    }
    assert "questions" not in json.dumps(draft)
    assert draft["summary"]["question_count"] == 8
    assert provider.calls[0]["supported_modes"] == ["most_likely"]
    assert provider.calls[0]["default_question_count"] == 8
    with factory() as db:
        assert db.scalar(select(func.count()).select_from(Game)) == 0
        assert db.scalar(select(func.count()).select_from(Room)) == 0
        assert db.scalar(select(func.count()).select_from(Question)) == 0
    created = save(client, draft)
    assert created.status_code == 201
    assert created.json()["source_type"] == "ai"
    with factory() as db:
        game = db.get(Game, created.json()["id"])
        assert game.original_prompt == prompt
        assert game.relationship == "roommates"
        assert game.ai_model == "test-model"
        assert game.generation_version == VERSION
        assert db.scalar(select(func.count()).select_from(Question)) == 8
        assert db.scalar(select(func.count()).select_from(Room)) == 0


def test_ai_game_runs_existing_multiplayer_engine_and_room_retry(setup):
    client, factory, provider, _ = setup
    draft = draft_for(client)
    saved = save(client, draft).json()
    assert save(client, draft).json()["id"] == saved["id"]
    body = {
        "game_id": saved["id"],
        "game_token": "a" * 64,
        "nickname": "房主",
        "session_token": "b" * 64,
    }
    response = client.post("/api/rooms", json=body)
    assert response.status_code == 201, response.text
    host = response.json()
    rid = host["room"]["id"]
    assert host["room"]["title"] == draft["summary"]["title"]
    assert host["room"]["questions"] == []
    assert "questions" not in saved
    assert client.post("/api/rooms", json=body).json()["room"]["id"] == rid
    guest = client.post(
        f"/api/rooms/{rid}/participants", json={"nickname": "朋友"}
    ).json()
    host_auth = {"Authorization": "Bearer " + host["session_token"]}
    started = client.post(f"/api/rooms/{rid}/start", headers=host_auth)
    assert started.status_code == 200
    assert [q["content"] for q in started.json()["questions"]] == [
        q["content"] for q in valid_game()["questions"]
    ]
    assert len(provider.calls) == 1
    for player in [host, guest]:
        for q in started.json()["questions"]:
            r = client.post(
                f"/api/rooms/{rid}/answers",
                headers={"Authorization": "Bearer " + player["session_token"]},
                json={
                    "question_id": q["id"],
                    "target_participant_id": host["room"]["me"]["id"],
                },
            )
            assert r.status_code == 200
    result = client.get(f"/api/rooms/{rid}/result", headers=host_auth).json()
    assert result["question_count"] == 8
    assert result["highest_consensus"]["max_votes"] == 2
    assert sum(p["total_votes"] for p in result["participants"]) == 16
    with factory() as db:
        assert db.scalar(select(func.count()).select_from(Game)) == 1
        assert db.scalar(select(func.count()).select_from(Room)) == 1
        assert db.scalar(select(func.count()).select_from(Answer)) == 16
    for _ in range(100):
        if client.get(f"/api/rooms/{rid}").json()["status"] == "FINISHED":
            break
        time.sleep(0.01)
    remix_response = client.post(f"/api/rooms/{rid}/remix")
    assert remix_response.status_code == 200
    remix = remix_response.json()
    assert "questions" not in json.dumps(remix)
    with factory() as db:
        stored = db.get(GameDraft, remix["draft"]["draft_id"])
        assert stored.data["game"]["questions"] == valid_game()["questions"]
        assert stored.data["original_prompt"].startswith("同款游戏：")
    remade = save(client, remix["draft"], token="c" * 64)
    assert remade.status_code == 201
    assert remade.json()["id"] != saved["id"]
    with factory() as db:
        qs = list(
            db.scalars(
                select(Question)
                .where(Question.game_id == remade.json()["id"])
                .order_by(Question.order)
            )
        )
        assert [q.content for q in qs] == [
            q["content"] for q in valid_game()["questions"]
        ]
    assert len(provider.calls) == 1


def test_regeneration_passes_server_held_avoid_questions_and_retries_overlap_once(
    setup,
):
    client, factory, provider, _ = setup
    old = draft_for(client)
    provider.outputs = [valid_game(), valid_game(), valid_game(suffix="新角度")]
    draft = draft_for(
        client,
        previous_draft_id=old["draft_id"],
        previous_draft_token=old["draft_token"],
    )
    assert len(provider.calls) == 3
    assert provider.calls[1]["avoid_questions"] == [
        q["content"] for q in valid_game()["questions"]
    ]
    assert "validation_feedback" in provider.calls[2]
    assert "questions" not in json.dumps(draft)
    with factory() as db:
        assert all(
            "新角度" in q["content"]
            for q in db.get(GameDraft, draft["draft_id"]).data["game"]["questions"]
        )


def test_invalid_output_retries_only_once_and_saves_nothing(setup):
    client, factory, provider, _ = setup
    bad = valid_game()
    bad["questions"][1]["order"] = 1
    provider.outputs = [bad]
    r = client.post("/api/ai/games/generate", json={"user_prompt": "给朋友设计一局"})
    assert r.status_code == 502
    assert r.headers["x-error-code"] == "validation_failed"
    assert len(provider.calls) == 2
    with factory() as db:
        assert db.scalar(select(func.count()).select_from(Game)) == 0


def test_transport_failure_timeout_and_unconfigured_are_normal_errors(setup):
    client, _, provider, _ = setup
    for code, expected in [
        ("connection_failed", 502),
        ("timeout", 504),
        ("refused", 502),
    ]:
        provider.outputs = [ProviderError(code)]
        provider.calls.clear()
        r = client.post("/api/ai/games/generate", json={"user_prompt": "朋友聚会"})
        assert r.status_code == expected
        assert len(provider.calls) == 1
    provider.configured = False
    r = client.post("/api/ai/games/generate", json={"user_prompt": "朋友聚会"})
    assert r.status_code == 503


def test_total_timeout(setup):
    _, factory, _, _ = setup

    async def run():
        designer = GameDesigner(
            FakeProvider(delay=0.1), DraftStore(factory), total_timeout=0.01
        )
        try:
            with pytest.raises(DesignerError) as exc:
                await designer.generate(GenerationRequest(user_prompt="朋友聚会"))
            assert exc.value.status == 504
        finally:
            await designer.close()

    asyncio.run(run())


def test_duplicate_requests_share_one_model_call_and_conflicting_id_is_rejected(setup):
    client, _, provider, _ = setup
    provider.delay = 0.05
    body = {"request_id": str(uuid4()), "user_prompt": "朋友聚会"}
    with ThreadPoolExecutor(max_workers=4) as pool:
        responses = list(
            pool.map(
                lambda _: client.post("/api/ai/games/generate", json=body), range(4)
            )
        )
    assert all(r.status_code == 200 for r in responses)
    assert len(provider.calls) == 1
    assert len({r.json()["draft_token"] for r in responses}) == 1
    assert (
        client.post(
            "/api/ai/games/generate", json={**body, "user_prompt": "另一主题"}
        ).status_code
        == 409
    )


def test_concurrent_confirmation_does_not_duplicate_game(setup):
    client, factory, _, _ = setup
    draft = draft_for(client)
    with ThreadPoolExecutor(max_workers=4) as pool:
        responses = list(pool.map(lambda _: save(client, draft), range(4)))
    assert all(r.status_code == 201 for r in responses)
    assert len({r.json()["id"] for r in responses}) == 1
    with factory() as db:
        assert db.scalar(select(func.count()).select_from(Game)) == 1


def test_invalid_expired_draft_and_room_ownership(setup):
    client, factory, _, _ = setup
    draft = draft_for(client)
    wrong = {**draft, "draft_token": "x" * 64}
    assert save(client, wrong).status_code == 422
    assert (
        client.post(
            "/api/games",
            json={
                "draft_id": draft["draft_id"],
                "draft_token": draft["draft_token"],
                "creation_token": "a" * 64,
                "questions": valid_game()["questions"],
            },
        ).status_code
        == 422
    )
    assert client.get(f"/api/ai/games/drafts/{draft['draft_id']}").status_code == 422
    auth = {"Authorization": "Bearer " + draft["draft_token"]}
    assert (
        client.get(f"/api/ai/games/drafts/{draft['draft_id']}", headers=auth).json()
        == draft
    )
    with factory.begin() as db:
        db.get(GameDraft, draft["draft_id"]).expires_at = int(time.time()) - 1
    assert save(client, draft).status_code == 422
    assert (
        client.get(
            f"/api/ai/games/drafts/{draft['draft_id']}", headers=auth
        ).status_code
        == 422
    )
    r = client.post(
        "/api/ai/games/generate",
        json={
            "user_prompt": "重新生成",
            "previous_draft_id": draft["draft_id"],
            "previous_draft_token": draft["draft_token"],
        },
    )
    assert r.status_code == 422
    draft = draft_for(client)
    game = save(client, draft).json()
    assert (
        client.post(
            "/api/rooms",
            json={"game_id": game["id"], "game_token": "x" * 64, "nickname": "陌生人"},
        ).status_code
        == 403
    )
    assert (
        client.post(
            "/api/rooms", json={"game_id": game["id"], "nickname": "陌生人"}
        ).status_code
        == 422
    )
    assert save(client, draft_for(client, "换个主题")).status_code == 409


def test_private_draft_survives_restart_and_is_never_in_waiting_snapshots(setup):
    client, factory, provider, _ = setup
    draft = draft_for(client)
    other = GameDesigner(provider, DraftStore(factory))
    with TestClient(
        create_app(factory.kw["bind"], factory, designer=other)
    ) as restarted:
        assert (
            other.drafts.retrieve(draft["draft_id"], draft["draft_token"]).model_dump()
            == draft
        )
        game = save(restarted, draft).json()
        host = restarted.post(
            "/api/rooms",
            json={"game_id": game["id"], "game_token": "a" * 64, "nickname": "房主"},
        ).json()
        rid = host["room"]["id"]
        assert host["room"]["questions"] == []
        assert host["room"]["question_count"] == 8
        assert restarted.get(f"/api/rooms/{rid}").json()["questions"] == []
        with restarted.websocket_connect(f"/ws/rooms/{rid}") as ws:
            assert ws.receive_json()["room"]["questions"] == []
            guest = restarted.post(
                f"/api/rooms/{rid}/participants", json={"nickname": "朋友"}
            ).json()
            assert guest["room"]["questions"] == []
            assert ws.receive_json()["room"]["questions"] == []
            started = restarted.post(
                f"/api/rooms/{rid}/start",
                headers={"Authorization": "Bearer " + host["session_token"]},
            ).json()
            assert len(started["questions"]) == 8
            assert len(ws.receive_json()["room"]["questions"]) == 8
    assert len(provider.calls) == 1


@pytest.mark.parametrize("count", [6, 12, 20])
def test_variable_question_count_can_create_room(setup, count):
    client, _, provider, _ = setup
    provider.outputs = [valid_game(count)]
    draft = draft_for(client)
    game = save(client, draft).json()
    response = client.post(
        "/api/rooms",
        json={"game_id": game["id"], "game_token": "a" * 64, "nickname": "房主"},
    )
    assert response.json()["room"]["questions"] == []
    assert response.json()["room"]["question_count"] == count


@pytest.mark.parametrize(
    "mutation",
    [
        "duplicate",
        "punctuation_duplicate",
        "wrong_order",
        "count_mismatch",
        "wrong_mode",
        "empty",
        "non_playable",
        "unsafe",
        "too_few",
        "too_many",
        "extra",
        "invalid_relationship",
    ],
)
def test_schema_business_constraints(mutation):
    data = valid_game()
    if mutation == "duplicate":
        data["questions"][1]["content"] = data["questions"][0]["content"]
    elif mutation == "punctuation_duplicate":
        data["questions"][1]["content"] = data["questions"][0]["content"].replace(
            "？", "?"
        )
    elif mutation == "wrong_order":
        data["questions"][1]["order"] = 1
    elif mutation == "count_mismatch":
        data["question_count"] = 7
    elif mutation == "wrong_mode":
        data["game_mode"] = "knows_me"
    elif mutation == "empty":
        data["title"] = " "
    elif mutation == "non_playable":
        data["questions"][0]["content"] = "你对创业的满意度是多少？"
    elif mutation == "unsafe":
        data["questions"][0]["content"] = "谁最可能酒后开车？"
    elif mutation == "too_few":
        data["questions"] = data["questions"][:5]
        data["question_count"] = 5
    elif mutation == "too_many":
        data = valid_game(20)
        data["questions"].append(
            {
                "order": 21,
                "content": "谁最可能临时召集朋友一起开会？",
                "type": "player_vote",
            }
        )
        data["question_count"] = 21
    elif mutation == "extra":
        data["secret"] = "unexpected"
    elif mutation == "invalid_relationship":
        data["relationship"] = "invented"
    with pytest.raises(ValidationError):
        GameGenerationResult.model_validate(data)


def test_supported_mode_and_prompt_privacy(setup, caplog):
    client, _, _, _ = setup
    private_prompt = "看看我和女朋友谁最可能旅行时忘带行李，电话13912345678"
    with caplog.at_level(logging.INFO, logger="game_designer"):
        draft = draft_for(client, private_prompt)
    assert draft["summary"]["adaptation_note"] is None
    assert private_prompt not in caplog.text
    assert "13912345678" not in caplog.text
    record = json.loads(
        next(r.message for r in caplog.records if r.name == "game_designer")
    )
    assert record["status"] == "success"
    assert record["question_count"] == 8
    assert record["generation_version"] == VERSION


@pytest.mark.parametrize("style", ["responses", "chat_completions"])
def test_provider_sends_strict_schema_and_credentials_stay_server_side(style):
    sent = []

    def handler(request):
        body = json.loads(request.content)
        sent.append(body)
        assert request.headers["authorization"] == "Bearer secret-test-only"
        if style == "responses":
            assert request.url.path == "/v1/responses"
            assert body["text"]["format"]["type"] == "json_schema"
            assert body["text"]["format"]["strict"] is True
            output = {
                "model": "test-model",
                "status": "completed",
                "output": [
                    {
                        "type": "message",
                        "content": [
                            {"type": "output_text", "text": json.dumps(valid_game())}
                        ],
                    }
                ],
            }
        else:
            assert request.url.path == "/v1/chat/completions"
            assert body["response_format"]["type"] == "json_schema"
            assert body["response_format"]["json_schema"]["strict"] is True
            output = {
                "model": "test-model",
                "choices": [
                    {
                        "finish_reason": "stop",
                        "message": {"content": json.dumps(valid_game())},
                    }
                ],
            }
        assert "secret-test-only" not in json.dumps(body)
        return httpx.Response(200, json=output)

    provider = OpenAICompatibleProvider(
        AISettings(
            api_key="secret-test-only",
            model="test-model",
            base_url="https://example.test/v1",
            api_style=style,
        ),
        httpx.MockTransport(handler),
    )
    response = asyncio.run(
        provider.generate(
            "system", {"user_prompt": "朋友"}, GameGenerationResult.model_json_schema()
        )
    )
    assert response.data["question_count"] == 8
    assert len(sent) == 1


def test_markdown_output_is_rejected_by_provider():
    def handler(request):
        return httpx.Response(
            200,
            json={
                "status": "completed",
                "model": "test-model",
                "output": [
                    {
                        "type": "message",
                        "content": [
                            {"type": "output_text", "text": "```json\n{}\n```"}
                        ],
                    }
                ],
            },
        )

    provider = OpenAICompatibleProvider(
        AISettings(api_key="secret-test-only", model="test-model"),
        httpx.MockTransport(handler),
    )
    with pytest.raises(InvalidStructuredOutput):
        asyncio.run(
            provider.generate("system", {}, GameGenerationResult.model_json_schema())
        )


def test_migration_preserves_stage_one_data_and_is_idempotent(tmp_path):
    engine = make_engine(f"sqlite:///{tmp_path / 'legacy.db'}")
    with engine.begin() as conn:
        conn.execute(
            text(
                "CREATE TABLE games (id VARCHAR(36) PRIMARY KEY,title VARCHAR(60) NOT NULL,game_mode VARCHAR(40) NOT NULL,created_at DATETIME NOT NULL)"
            )
        )
        conn.execute(
            text(
                "INSERT INTO games VALUES ('legacy-game','原来的游戏','most_likely','2026-09-29 10:00:00')"
            )
        )
    Base.metadata.create_all(engine)
    with engine.begin() as conn:
        conn.execute(
            text(
                "INSERT INTO rooms (id,game_id,room_code,status,version,created_at) VALUES ('legacy-room','legacy-game','OLDCODE1','WAITING',1,'2026-09-29 10:00:00')"
            )
        )
        conn.execute(
            text(
                "INSERT INTO questions (id,game_id,content,\"order\") VALUES ('legacy-question','legacy-game','谁最可能突然去旅行？',1)"
            )
        )
    migrate(engine)
    migrate(engine)
    factory = sessionmaker(engine, expire_on_commit=False)
    with factory() as db:
        assert db.get(Game, "legacy-game").title == "原来的游戏"
        assert db.get(Game, "legacy-game").source_type == "system"
        assert db.get(Game, "legacy-game").language == "zh-CN"
        assert db.get(Room, "legacy-room").game_id == "legacy-game"
        assert db.get(Question, "legacy-question").content == "谁最可能突然去旅行？"
        assert db.scalar(select(func.count()).select_from(Game)) == 1
    assert "generation_version" in {
        c["name"] for c in inspect(engine).get_columns("games")
    }
    engine.dispose()
