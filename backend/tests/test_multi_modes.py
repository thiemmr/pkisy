import asyncio
import copy
import json
import time
from concurrent.futures import ThreadPoolExecutor

import pytest
from app.ai.analyst import ResultAnalyst
from app.ai.designer import GameDesigner
from app.ai.drafts import DraftStore
from app.ai.mode_analysis import ModeResultAnalysis
from app.ai.provider import ProviderError, ProviderResponse
from app.ai.router import GameModeRouter
from app.ai.schemas import parse_game
from app.database import make_engine
from app.game_modes import registry
from app.main import create_app
from app.migrations import migrate
from app.models import Answer, GameDraft, Result, ResultFactsRecord, Room
from fastapi.testclient import TestClient
from pydantic import ValidationError
from sqlalchemy import func, select, text
from sqlalchemy.orm import sessionmaker
from test_designer import FakeProvider, draft_for, save, valid_game
from test_game import auth


def knows_game():
    questions = [
        "压力大时你最希望朋友怎么陪伴？",
        "周末空闲时你最想怎样放松？",
        "旅行遇到大雨时你会怎么选择？",
        "疲惫下班后你最想要什么安排？",
        "生日这一天你希望怎么度过？",
        "到陌生城市你会先去什么地方？",
        "面对临时邀约你通常如何回答？",
        "朋友请吃饭时你最想吃什么？",
    ]
    return {
        "title": "我们的小默契",
        "description": "先回答自己，再猜猜彼此的日常偏好。",
        "game_mode": "knows_me",
        "theme": "日常默契",
        "relationship": "couple",
        "tone": "warm",
        "question_count": 8,
        "config": {
            "required_players": 2,
            "categories": ["daily_habits", "emotion", "travel"],
        },
        "questions": [
            {
                "order": i + 1,
                "content": q,
                "type": "self_choice",
                "category": ["daily_habits", "emotion", "travel"][i % 3],
                "options": [
                    {"id": "A", "text": "安静地独处一会儿"},
                    {"id": "B", "text": "和熟悉的朋友聊聊"},
                    {"id": "C", "text": "去户外换个环境"},
                ],
            }
            for i, q in enumerate(questions)
        ],
        "adaptation_note": None,
    }


def role_game():
    data = knows_game()
    data.update(
        title="宿舍创业队",
        description="看看你们遇到创业情境时的选择风格。",
        game_mode="role_test",
        theme="创业",
        relationship="roommates",
    )
    data["config"] = {
        "min_players": 2,
        "max_players": 8,
        "dimensions": [
            {"id": "action", "name": "行动"},
            {"id": "planning", "name": "规划"},
            {"id": "social", "name": "沟通"},
        ],
    }
    for i, q in enumerate(data["questions"]):
        q.pop("category")
        q.update(
            type="scenario_choice" if i % 2 == 0 else "single_choice",
            content=f"项目进入第{i + 1}个新阶段时，你最先想做什么？",
        )
        for o, scores in zip(q["options"], [[2, 0, 1], [0, 2, 1], [1, 1, 3]]):
            o["config"] = {
                "scores": [
                    {"dimension_id": d, "score": s}
                    for d, s in zip(["action", "planning", "social"], scores)
                ]
            }
    return data


def mode_analysis(facts):
    public = [e for e in facts["evidence"] if not e["private"]]
    group = next(e["id"] for e in public if e["participant_id"] is None)
    return {
        "group_summary": {
            "headline": "你们的选择，拼出了自己的故事",
            "description": "这些选择值得在下次见面时再聊聊。",
            "evidence_ids": [group],
        },
        "participant_results": [
            {
                "participant_id": p["participant_id"],
                "role_name": "本局主题玩家",
                "role_tagline": "这次的选择，有自己的风格。",
                "summary": "你的本局亮点，藏在这些场景里。",
                "highlights": [
                    e["id"]
                    for e in public
                    if e["participant_id"] == p["participant_id"]
                ][:2],
                "fun_fact": None,
                "fun_fact_evidence_ids": [],
            }
            for p in facts["participants"]
        ],
        "interesting_findings": [
            {
                "type": "group_pattern",
                "title": "你们的团队故事",
                "description": "组合里的特点来自本局选择。",
                "evidence_ids": [group],
            },
            {
                "type": "surprise",
                "title": "值得再聊聊",
                "description": "朋友的故事还有下一章。",
                "evidence_ids": [group],
            },
        ],
        "share_text": "我们的主题游戏结果揭晓了，来看看这一局。",
        "share_evidence_ids": [group],
    }


class ModeAnalystProvider:
    configured = True
    model = "mode-test-analyst"

    def __init__(self, error=None):
        self.calls, self.error = [], error

    async def generate(self, prompt, payload, schema):
        self.calls.append((prompt, copy.deepcopy(payload), schema))
        await asyncio.sleep(0.01)
        if self.error:
            raise ProviderError(self.error)
        return ProviderResponse(mode_analysis(payload["result_facts"]), self.model)


@pytest.fixture
def setup(tmp_path):
    engine = make_engine(f"sqlite:///{tmp_path / 'modes.db'}")
    factory = sessionmaker(engine, expire_on_commit=False)
    provider = FakeProvider([knows_game()])
    analyst = ModeAnalystProvider()
    designer = GameDesigner(provider, DraftStore(factory))
    with TestClient(
        create_app(engine, factory, designer=designer, analyst=ResultAnalyst(analyst))
    ) as client:
        yield client, factory, provider, analyst
    engine.dispose()


def create_mode(setup, mode, count=2, question_count=8, capacity=None):
    client, _, provider, _ = setup
    generated = {
        "knows_me": knows_game,
        "role_test": role_game,
        "most_likely": valid_game,
    }[mode]()
    if question_count != 8:
        if mode == "most_likely":
            generated = valid_game(question_count)
        else:
            originals = generated["questions"]
            generated["questions"] = []
            for i in range(question_count):
                question = copy.deepcopy(originals[i % len(originals)])
                question["order"] = i + 1
                question["content"] += f"（第{i + 1}次活动）"
                generated["questions"].append(question)
            generated["question_count"] = question_count
    if capacity is not None and mode != "knows_me":
        generated.setdefault("config", {})["max_players"] = capacity
    provider.outputs = [generated]
    draft = draft_for(
        client,
        "我和女朋友想看看谁更了解谁"
        if mode == "knows_me"
        else "我们创业分别是什么角色"
        if mode == "role_test"
        else "朋友们谁最可能创业",
    )
    assert draft["summary"]["game_mode"] == mode
    assert not any(
        x in json.dumps(draft)
        for x in ['"questions"', '"dimensions"', '"scores"', '"options"']
    )
    saved = save(client, draft).json()
    host = client.post(
        "/api/rooms",
        json={"game_id": saved["id"], "game_token": "a" * 64, "nickname": "阿甲"},
    ).json()
    rid = host["room"]["id"]
    players = [host]
    for i in range(count - 1):
        players.append(
            client.post(
                f"/api/rooms/{rid}/participants",
                json={"nickname": "阿乙" if i == 0 else f"朋友{i}"},
            ).json()
        )
    assert host["room"]["questions"] == []
    assert len(provider.calls) == 1
    return rid, players


@pytest.mark.parametrize("mode", ["knows_me", "role_test"])
@pytest.mark.parametrize("playing", [False, True])
def test_host_can_end_mode_without_exposing_questions_or_running_analysis(
    setup, mode, playing
):
    client, factory, _, analyst = setup
    rid, players = create_mode(setup, mode)
    if playing:
        assert (
            client.post(f"/api/rooms/{rid}/start", headers=auth(players[0])).status_code
            == 200
        )
    response = client.post(f"/api/rooms/{rid}/leave", headers=auth(players[0]))
    assert response.status_code == 200
    assert response.json()["status"] == "CANCELLED"
    assert response.json()["questions"] == []
    own = client.get(f"/api/rooms/{rid}", headers=auth(players[1])).json()
    assert own["status"] == "CANCELLED"
    assert not own["me"]["is_host"]
    assert (
        client.post(f"/api/rooms/{rid}/start", headers=auth(players[0])).status_code
        == 409
    )
    with factory() as db:
        from app.models import Result

        assert db.get(Result, rid) is None
    assert not analyst.calls


def start(client, rid, players):
    response = client.post(f"/api/rooms/{rid}/start", headers=auth(players[0]))
    assert response.status_code == 200, response.text
    return response.json()["questions"]


def choose(client, rid, player, q, option, kind=None, **extra):
    return client.post(
        f"/api/rooms/{rid}/answers",
        headers=auth(player),
        json={
            "question_id": q["id"],
            "selected_option_id": option,
            "answer_type": kind or q["type"],
            **extra,
        },
    )


def await_result(client, rid, player):
    for _ in range(100):
        r = client.get(f"/api/rooms/{rid}/result", headers=auth(player))
        if r.status_code == 200 and r.json()["room_status"] == "FINISHED":
            return r.json()
        time.sleep(0.02)
    pytest.fail("分析工作未结束")


def finish_knows(client, rid, players, qs):
    for i, p in enumerate(players):
        for q in qs:
            response = choose(client, rid, p, q, "A" if i == 0 else "B", "self_choice")
            assert response.status_code == 200, response.text
    for i, p in enumerate(players):
        for j, q in enumerate(qs):
            correct = j < (6 if i == 0 else 4)
            response = choose(
                client,
                rid,
                p,
                q,
                ("B" if i == 0 else "A") if correct else "C",
                "guess_choice",
            )
            assert response.status_code == 200, response.text


def test_registry_and_explicit_intent_routing():
    assert set(registry.handlers) == {"most_likely", "knows_me", "role_test"}
    router = GameModeRouter()
    assert router.explicit("我们宿舍四个人看看谁最容易创业") == "most_likely"
    assert router.explicit("我和女朋友想看看谁更了解谁") == "knows_me"
    assert (
        router.explicit("我们宿舍四个人如果一起创业，看看分别是什么角色") == "role_test"
    )
    assert router.explicit("情侣默契测试") is None
    assert router.explicit("不要角色测试，只想看看谁最可能创业") is None
    assert router.explicit("看看谁最容易创业，不要太无聊") == "most_likely"
    assert router.explicit("谁最可能创业，也看看分别是什么角色") is None


def test_ambiguous_intent_uses_small_router():
    provider = FakeProvider([{"game_mode": "knows_me"}])
    assert asyncio.run(GameModeRouter().route("情侣默契测试", provider)) == "knows_me"
    assert provider.calls == [{"user_prompt": "情侣默契测试"}]


def test_knows_two_only_phase_gate_privacy_and_idempotence(setup):
    client, factory, _, _ = setup
    rid, players = create_mode(setup, "knows_me", count=1)
    assert (
        client.post(f"/api/rooms/{rid}/start", headers=auth(players[0])).status_code
        == 409
    )
    players.append(
        client.post(f"/api/rooms/{rid}/participants", json={"nickname": "阿乙"}).json()
    )
    assert (
        client.post(
            f"/api/rooms/{rid}/participants", json={"nickname": "第三人"}
        ).status_code
        == 409
    )
    assert (
        client.post(f"/api/rooms/{rid}/start", headers=auth(players[1])).status_code
        == 403
    )
    qs = start(client, rid, players)
    assert (
        choose(client, rid, players[0], qs[0], "B", "guess_choice").status_code == 409
    )
    assert choose(client, rid, players[0], qs[1], "A", "self_choice").status_code == 422
    assert choose(client, rid, players[0], qs[0], "Z", "self_choice").status_code == 422
    assert (
        choose(
            client,
            rid,
            players[0],
            qs[0],
            "A",
            "self_choice",
            subject_participant_id=players[1]["room"]["me"]["id"],
        ).status_code
        == 422
    )
    for q in qs:
        assert choose(client, rid, players[0], q, "A", "self_choice").status_code == 200
    own = client.get(f"/api/rooms/{rid}", headers=auth(players[0])).json()
    other = client.get(f"/api/rooms/{rid}", headers=auth(players[1])).json()
    assert own["mode_phase"] == "SELF_ANSWER" and own["me"]["phase_complete"]
    assert own["finished_count"] == 1 and not other["me"]["answers"]
    assert not any(
        k in json.dumps(other)
        for k in ['"correct"', '"actual_option"', '"knowledge_of_other"']
    )
    assert (
        client.get(f"/api/rooms/{rid}", headers={"Cookie": ""}).json()["questions"]
        == []
    )
    with client.websocket_connect(f"/ws/rooms/{rid}") as ws:
        snap = ws.receive_json()["room"]
        assert "me" not in snap and snap["questions"] == []
        for q in qs:
            r = choose(client, rid, players[1], q, "B", "self_choice")
            assert r.status_code == 200
        state = r.json()
        assert state["mode_phase"] == "GUESS_OTHER" and state["finished_count"] == 0
        assert state["me"]["answers"] == [] and not state["me"]["phase_complete"]
        assert all(q["type"] == "guess_choice" for q in state["questions"])
        events = []
        for _ in range(10):
            event = ws.receive_json()
            events.append(event["type"])
            assert '"answers"' not in json.dumps(
                event
            ) and '"correct"' not in json.dumps(event)
        assert events[-1] == "mode_phase_changed"
        assert (
            "participant_phase_finished" in events
            and "participant_finished" not in events
        )
    # Replay an old self answer after phase transition cannot become a guess.
    assert choose(client, rid, players[0], qs[0], "A", "self_choice").status_code == 200
    assert choose(client, rid, players[0], qs[0], "B", "self_choice").status_code == 409
    with factory() as db:
        assert db.scalar(select(func.count()).select_from(Answer)) == 16
    for q in qs:
        assert (
            choose(client, rid, players[0], q, "B", "guess_choice").status_code == 200
        )
    assert (
        client.get(f"/api/rooms/{rid}/result", headers=auth(players[0])).status_code
        == 409
    )
    assert not client.get(f"/api/rooms/{rid}", headers=auth(players[1])).json()["me"][
        "answers"
    ]


def test_knows_deterministic_scores_categories_facts_analysis_share_and_remix(setup):
    client, factory, _, analyst = setup
    rid, players = create_mode(setup, "knows_me")
    qs = start(client, rid, players)
    finish_knows(client, rid, players, qs)
    result = await_result(client, rid, players[0])
    assert [p["knowledge_of_other"]["correct"] for p in result["participants"]] == [
        6,
        4,
    ]
    assert result["participants"][0]["categories"]["travel"] == {
        "correct": 2,
        "total": 2,
        "ratio": 1.0,
    }
    assert result["participants"][1]["categories"]["emotion"]["correct"] == 1
    assert (
        len(result["mutual_matches"]) == 4
        and len(result["mutual_misses"]) == 2
        and len(result["one_sided_matches"]) == 2
    )
    assert [c["category"] for c in result["largest_gaps"]] == ["travel"]
    assert (
        result["analysis"]["status"] == "completed"
        and result["analysis"]["analysis_version"] == "knows_me_result_analyst_v1"
    )
    assert len(analyst.calls) == 1 and "定向了解程度" in analyst.calls[0][0]
    payload = json.dumps(analyst.calls[0][1])
    assert not any(
        x in payload
        for x in ['"actual_option"', '"guessed_option"', '"selected_option_id"']
    )
    with factory() as db:
        facts = db.get(ResultFactsRecord, rid)
        assert facts.facts_version == "knows-me-facts-v1"
        assert facts.data["participants"][0]["knowledge_of_other"]["ratio"] == 0.75
        assert db.scalar(select(func.count()).select_from(Answer)) == 32
    public = client.get(f"/api/rooms/{rid}/share").json()
    assert public["questions"] == [] and "actual_option" not in json.dumps(public)
    assert (
        "fun_fact" not in json.dumps(public)
        and public["participants"] == result["participants"]
    )
    assert (
        client.get(f"/api/rooms/{rid}/result", headers={"Cookie": ""}).status_code
        == 401
    )
    assert (
        choose(client, rid, players[1], qs[-1], "C", "guess_choice").status_code == 200
    )
    remix = client.post(f"/api/rooms/{rid}/remix").json()["draft"]
    assert remix["summary"]["game_mode"] == "knows_me"
    with factory() as db:
        assert (
            db.get(GameDraft, remix["draft_id"]).data["game"]["questions"]
            == knows_game()["questions"]
        )
    assert len(analyst.calls) == 1


@pytest.mark.parametrize("same", [False, True])
def test_role_scores_normalization_rank_and_hidden_scoring(setup, same):
    client, factory, _, analyst = setup
    rid, players = create_mode(setup, "role_test", count=4)
    qs = start(client, rid, players)
    assert not any(
        k in json.dumps(qs) for k in ['"config"', '"scores"', '"dimensions"']
    )
    assert (
        client.get(f"/api/rooms/{rid}", headers={"Cookie": ""}).json()["questions"]
        == []
    )
    assert choose(client, rid, players[0], qs[0], "A", "self_choice").status_code == 422
    for i, p in enumerate(players):
        for q in qs:
            assert (
                choose(
                    client, rid, p, q, "A" if same else ["A", "B", "C", "A"][i]
                ).status_code
                == 200
            )
    result = await_result(client, rid, players[0])
    a = result["participants"][0]
    assert a["raw_dimensions"] == {"action": 16, "planning": 0, "social": 8}
    assert a["dimensions"] == {"action": 100.0, "planning": 0.0, "social": 0.0}
    assert a["top_dimensions"] == ["action"] and a["lowest_dimensions"] == [
        "planning",
        "social",
    ]
    assert a["relative_ranks"]["action"] == 1
    if not same:
        c = result["participants"][2]
        assert c["dimensions"] == {"action": 50.0, "planning": 50.0, "social": 100.0}
        assert c["relative_ranks"]["action"] == 3
        assert result["group_patterns"]["averages"] == {
            "action": 62.5,
            "planning": 37.5,
            "social": 25.0,
        }
    assert result["group_patterns"]["similar_profiles"] == same
    assert result["analysis"]["status"] == "completed"
    assert result["analysis"]["analysis_version"] == "role_test_result_analyst_v1"
    assert len(analyst.calls) == 1 and "相对最高" in analyst.calls[0][0]
    with factory() as db:
        facts = db.get(ResultFactsRecord, rid)
        assert (
            facts.facts_version == "role-test-facts-v1"
            and facts.data["participants"][0]["dimensions"] == a["dimensions"]
        )
        db_result = copy.deepcopy(db.get(Result, rid).data)
        assert len(list(db.scalars(select(Answer)))) == 32
    for _ in range(2):
        assert (
            client.get(f"/api/rooms/{rid}/result", headers=auth(players[0])).json()[
                "participants"
            ]
            == result["participants"]
        )
    assert len(analyst.calls) == 1
    public = client.get(f"/api/rooms/{rid}/share").json()
    assert public["participants"] == result["participants"]
    assert "selected_option_id" not in json.dumps(
        public
    ) and '"scores"' not in json.dumps(public)
    remix = client.post(f"/api/rooms/{rid}/remix").json()["draft"]
    assert "dimensions" not in json.dumps(remix)
    with factory() as db:
        new_game = db.get(GameDraft, remix["draft_id"]).data["game"]
        assert new_game["config"] == role_game()["config"]
        assert new_game["questions"] == role_game()["questions"]
        assert db.get(Result, rid).data == db_result


@pytest.mark.parametrize("mode", ["knows_me", "role_test"])
def test_new_modes_ai_failure_keeps_results_and_retry_is_explicit(setup, mode):
    client, _, _, analyst = setup
    analyst.error = "timeout"
    rid, players = create_mode(setup, mode)
    qs = start(client, rid, players)
    if mode == "knows_me":
        finish_knows(client, rid, players, qs)
    else:
        for p in players:
            for q in qs:
                assert choose(client, rid, p, q, "A").status_code == 200
    result = await_result(client, rid, players[0])
    assert (
        result["analysis"]["status"] == "failed"
        and result["analysis"]["error_code"] == "timeout"
    )
    assert client.get(f"/api/rooms/{rid}/share").status_code == 200
    assert len(analyst.calls) == 1
    analyst.error = None
    assert (
        client.post(
            f"/api/rooms/{rid}/analysis/retry", headers=auth(players[0])
        ).status_code
        == 202
    )
    repaired = await_result(client, rid, players[0])
    assert (
        repaired["participants"] == result["participants"]
        and repaired["analysis"]["status"] == "completed"
    )
    assert len(analyst.calls) == 2


def test_role_accepts_eight_players_and_rejects_ninth(setup):
    client, _, _, _ = setup
    rid, players = create_mode(setup, "role_test", count=8)
    assert (
        client.post(
            f"/api/rooms/{rid}/participants", json={"nickname": "第九人"}
        ).status_code
        == 409
    )
    qs = start(client, rid, players)
    assert len(qs) == 8
    for p in players:
        for q in qs:
            assert choose(client, rid, p, q, "A").status_code == 200
    result = await_result(client, rid, players[0])
    assert len(result["analysis"]["data"]["participant_results"]) == 8


@pytest.mark.parametrize(
    "mode,mutation",
    [
        ("knows_me", "wrong_type"),
        ("knows_me", "wrong_count"),
        ("knows_me", "missing_category"),
        ("knows_me", "duplicate_option"),
        ("role_test", "unknown_dimension"),
        ("role_test", "fixed_scores"),
        ("role_test", "duplicate_dimension"),
        ("role_test", "unsafe_option"),
        ("role_test", "score_in_text"),
        ("knows_me", "control_character"),
    ],
)
def test_mode_specific_generation_validation(mode, mutation):
    data = knows_game() if mode == "knows_me" else role_game()
    if mutation == "wrong_type":
        data["questions"][0]["type"] = "player_vote"
    elif mutation == "wrong_count":
        data["questions"].pop()
    elif mutation == "missing_category":
        data["config"]["categories"].pop()
    elif mutation == "duplicate_option":
        data["questions"][0]["options"][1]["id"] = "A"
    elif mutation == "unknown_dimension":
        data["questions"][0]["options"][0]["config"]["scores"][0]["dimension_id"] = (
            "made_up"
        )
    elif mutation == "fixed_scores":
        for q in data["questions"]:
            for o in q["options"]:
                o["config"]["scores"] = [{"dimension_id": "action", "score": 1}]
    elif mutation == "duplicate_dimension":
        data["config"]["dimensions"][1] = data["config"]["dimensions"][0]
    elif mutation == "unsafe_option":
        data["questions"][0]["options"][0]["text"] = "酒后开车"
    elif mutation == "score_in_text":
        data["questions"][0]["options"][0]["text"] = "马上行动，执行力+2"
    elif mutation == "control_character":
        data["questions"][0]["content"] = "第一行文字\n第二行文字"
    with pytest.raises(ValidationError):
        parse_game(data)


@pytest.mark.parametrize("mode", ["most_likely", "knows_me", "role_test"])
def test_twenty_question_game_completes_with_maximum_players_and_analysis(setup, mode):
    client, factory, provider, analyst = setup
    count = 2 if mode == "knows_me" else 20
    rid, players = create_mode(setup, mode, count=count, question_count=20, capacity=20)
    assert provider.calls[0]["max_question_count"] == 20
    assert provider.calls[0]["max_player_count"] == count
    assert (
        client.post(
            f"/api/rooms/{rid}/participants", json={"nickname": "超额玩家"}
        ).status_code
        == 409
    )
    questions = start(client, rid, players)
    assert len(questions) == 20
    if mode == "knows_me":
        finish_knows(client, rid, players, questions)
    else:
        for index, player in enumerate(players):
            for question in questions:
                if mode == "most_likely":
                    response = client.post(
                        f"/api/rooms/{rid}/answers",
                        headers=auth(player),
                        json={
                            "question_id": question["id"],
                            "answer_type": "player_vote",
                            "target_participant_id": players[index]["room"]["me"]["id"],
                        },
                    )
                else:
                    response = choose(client, rid, player, question, "A")
                assert response.status_code == 200, response.text
    result = await_result(client, rid, players[0])
    assert result["question_count"] == 20
    assert result["participant_count"] == count
    assert result["analysis"]["status"] == "completed"
    assert len(result["analysis"]["data"]["participant_results"]) == count
    assert len(analyst.calls) == 1
    public = client.get(f"/api/rooms/{rid}/share").json()
    assert public["participant_count"] == count
    assert len(public["analysis"]["data"]["participant_results"]) == count
    with factory() as db:
        assert db.scalar(select(func.count()).select_from(Answer)) == count * 20 * (
            2 if mode == "knows_me" else 1
        )


@pytest.mark.parametrize("mode", ["most_likely", "role_test"])
def test_multiplayer_game_rejects_capacity_over_twenty(mode):
    game = valid_game() if mode == "most_likely" else role_game()
    game.setdefault("config", {})["max_players"] = 21
    with pytest.raises(ValidationError):
        parse_game(game)


def test_existing_vote_schema_is_still_accepted():
    game = parse_game(valid_game())
    assert game.game_mode == "most_likely" and game.config.max_players == 20


def test_concurrent_self_phase_transition_and_replays(setup):
    client, factory, _, _ = setup
    rid, players = create_mode(setup, "knows_me")
    qs = start(client, rid, players)
    for p in players:
        for q in qs[:-1]:
            assert choose(client, rid, p, q, "A", "self_choice").status_code == 200
    with ThreadPoolExecutor(max_workers=4) as pool:
        responses = list(
            pool.map(
                lambda p: choose(client, rid, p, qs[-1], "A", "self_choice"),
                players * 2,
            )
        )
    assert all(r.status_code == 200 for r in responses)
    state = client.get(f"/api/rooms/{rid}", headers=auth(players[0])).json()
    assert state["mode_phase"] == "GUESS_OTHER" and state["finished_count"] == 0
    with factory() as db:
        assert db.scalar(select(func.count()).select_from(Answer)) == 16


def test_answers_migration_preserves_legacy_votes_and_foreign_keys(setup):
    client, factory, _, _ = setup
    host = client.post(
        "/api/rooms", json={"title": "旧投票局", "nickname": "老玩家"}
    ).json()
    rid = host["room"]["id"]
    guest = client.post(
        f"/api/rooms/{rid}/participants", json={"nickname": "朋友"}
    ).json()
    qs = start(client, rid, [host, guest])
    client.post(
        f"/api/rooms/{rid}/answers",
        headers=auth(host),
        json={
            "question_id": qs[0]["id"],
            "target_participant_id": host["room"]["me"]["id"],
        },
    )
    with factory() as db:
        old = db.scalar(select(Answer))
        preserved = (
            old.id,
            old.room_id,
            old.question_id,
            old.participant_id,
            old.target_participant_id,
            old.created_at,
        )
    engine = factory.kw["bind"]
    with engine.begin() as c:
        c.exec_driver_sql("DROP TABLE answers")
        c.exec_driver_sql(
            "CREATE TABLE answers (id VARCHAR(36) PRIMARY KEY,room_id VARCHAR(36) NOT NULL REFERENCES rooms(id),question_id VARCHAR(36) NOT NULL REFERENCES questions(id),voter_participant_id VARCHAR(36) NOT NULL REFERENCES participants(id),target_participant_id VARCHAR(36) NOT NULL REFERENCES participants(id),created_at DATETIME NOT NULL, CONSTRAINT uq_answer_vote UNIQUE(room_id,question_id,voter_participant_id))"
        )
        c.execute(
            text("INSERT INTO answers VALUES (:id,:r,:q,:p,:t,:at)"),
            dict(zip(["id", "r", "q", "p", "t", "at"], preserved)),
        )
    migrate(engine)
    migrate(engine)
    with factory() as db:
        new = db.scalar(select(Answer))
        assert (
            new.id,
            new.room_id,
            new.question_id,
            new.participant_id,
            new.target_participant_id,
            new.created_at,
        ) == preserved
        assert (
            new.voter_participant_id == new.participant_id
            and new.answer_type == "player_vote"
        )
        assert db.execute(text("PRAGMA foreign_key_check")).fetchall() == []
        assert db.get(Room, rid).mode_phase == "ANSWERING"


@pytest.mark.parametrize("mode", ["knows_me", "role_test"])
@pytest.mark.parametrize(
    "mutation", ["foreign_evidence", "diagnosis", "overwrite_scores", "wrong_finding"]
)
def test_new_analyst_cannot_reassign_facts_or_add_scores(setup, mode, mutation):
    client, factory, _, _ = setup
    rid, players = create_mode(setup, mode)
    qs = start(client, rid, players)
    if mode == "knows_me":
        finish_knows(client, rid, players, qs)
    else:
        for p in players:
            for q in qs:
                assert choose(client, rid, p, q, "A").status_code == 200
    await_result(client, rid, players[0])
    with factory() as db:
        facts = registry.get(mode).facts_model.model_validate(
            db.get(ResultFactsRecord, rid).data
        )
        before = copy.deepcopy(db.get(Result, rid).data)
    data = mode_analysis(facts.model_dump())
    if mutation == "foreign_evidence":
        data["participant_results"][0]["highlights"] = data["participant_results"][1][
            "highlights"
        ]
    elif mutation == "diagnosis":
        data["group_summary"]["description"] = "你们感情有问题，应该分手。"
    elif mutation == "overwrite_scores":
        data["participant_results"][0]["dimensions"] = {"made_up": 999}
    else:
        data["interesting_findings"][0]["type"] = "self_perception"
    with pytest.raises(ValueError):
        ModeResultAnalysis.model_validate(data).validate_facts(facts)
    with factory() as db:
        assert db.get(Result, rid).data == before


def test_mode_analyst_keeps_idioms_and_renders_numbers_from_evidence(setup):
    client, factory, _, _ = setup
    rid, players = create_mode(setup, "role_test")
    qs = start(client, rid, players)
    for p in players:
        for q in qs:
            assert choose(client, rid, p, q, "A").status_code == 200
    await_result(client, rid, players[0])
    with factory() as db:
        facts = registry.get("role_test").facts_model.model_validate(
            db.get(ResultFactsRecord, rid).data
        )
    data = mode_analysis(facts.model_dump())
    data["participant_results"][0]["summary"] = (
        "你的得分是999分。一拍即合的脑洞伙伴，值得下次再一起玩。"
    )
    analysis = ModeResultAnalysis.model_validate(data).validate_facts(facts)
    assert "999" not in analysis.participant_results[0].summary
    assert "一拍即合" in analysis.participant_results[0].summary
    assert len(analysis.corrections) == 1


def test_knows_generation_redacts_private_prompt_in_logs(setup, caplog):
    client, _, _, _ = setup
    prompt = "我和女朋友谁更了解谁，电话13912345678"
    with caplog.at_level("INFO", logger="game_designer"):
        draft = draft_for(client, prompt)
    assert draft["summary"]["game_mode"] == "knows_me"
    assert "13912345678" not in caplog.text and prompt not in caplog.text


def test_public_catalog_matches_registered_modes_without_private_content(setup):
    client, _, provider, _ = setup
    response = client.get("/api/game-modes")
    assert response.status_code == 200
    modes = response.json()["modes"]
    assert [item["id"] for item in modes] == list(registry.handlers)
    assert len(modes) == 3
    assert len({item["id"] for item in modes}) == len(modes)
    for item in modes:
        assert set(item) == {"id", "names", "descriptions"}
        assert set(item["names"]) == {"en", "zh-CN", "ja", "ko"}
        assert set(item["descriptions"]) == {"en", "zh-CN", "ja", "ko"}
    assert not provider.calls


@pytest.mark.parametrize("mode", ["most_likely", "knows_me", "role_test"])
def test_unified_designer_chooses_mode_from_user_input(setup, mode):
    client, _, provider, _ = setup
    provider.outputs = [
        {"most_likely": valid_game, "knows_me": knows_game, "role_test": role_game}[
            mode
        ]()
    ]
    prompt = {
        "most_likely": "我们四个舍友，谁最可能创业",
        "knows_me": "我和女朋友想看看谁更了解谁",
        "role_test": "我们四个人创业分别是什么角色",
    }[mode]
    draft = draft_for(client, prompt)
    assert draft["summary"]["game_mode"] == mode
    assert len(provider.calls) == 1
    assert provider.calls[0]["supported_modes"] == [mode]
    assert "questions" not in draft["summary"]


@pytest.mark.parametrize("mode", ["most_likely", "knows_me", "role_test", "hot_takes"])
def test_client_cannot_force_a_mode_in_unified_generation(setup, mode):
    client, _, provider, _ = setup
    response = client.post(
        "/api/ai/games/generate",
        json={"user_prompt": "朋友聚会", "game_mode": mode},
    )
    assert response.status_code == 422
    assert not provider.calls
