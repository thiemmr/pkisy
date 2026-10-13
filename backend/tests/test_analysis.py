import asyncio
import copy
import json
import time
from concurrent.futures import ThreadPoolExecutor
from uuid import uuid4

import pytest
from app.ai.analyst import ResultAnalyst
from app.ai.provider import ProviderError, ProviderResponse
from app.database import Base, make_engine
from app.main import create_app
from app.migrations import migrate
from app.models import (
    Answer,
    Game,
    Participant,
    Question,
    Result,
    ResultAnalysis,
    ResultEvent,
    ResultFactsRecord,
    Room,
)
from fastapi.testclient import TestClient
from sqlalchemy import func, select
from sqlalchemy.orm import sessionmaker
from sqlalchemy.schema import CreateTable


def valid_analysis(facts):
    public = [f for f in facts["evidence"] if not f["private"]]
    c = next(f for f in public if f["kind"] == "consensus")
    d = next(f for f in public if f["kind"] == "disagreement")
    roles = []
    for p in facts["participants"]:
        ids = [f["id"] for f in public if f["participant_id"] == p["participant_id"]][
            :3
        ]
        private = next(
            (
                f
                for f in facts["evidence"]
                if f["private"] and f["participant_id"] == p["participant_id"]
            ),
            None,
        )
        roles.append(
            {
                "participant_id": p["participant_id"],
                "role_name": "朋友局显眼包",
                "role_tagline": "朋友的直觉已经替你安排好了",
                "summary": "这一局的选择里，你有属于自己的朋友印象。",
                "highlights": ids,
                "fun_fact": "这次你的信心很有存在感。" if private else None,
                "fun_fact_evidence_ids": [private["id"]] if private else [],
            }
        )
    findings = [
        {
            "type": "consensus",
            "title": "朋友的默契时刻",
            "description": "这道题的选择最集中。",
            "evidence_ids": [c["id"]],
        },
        {
            "type": "disagreement",
            "title": "各有各的小想法",
            "description": "这是这局选择最分散的题目。",
            "evidence_ids": [d["id"]],
        },
    ]
    private = next((f for f in facts["evidence"] if f["private"]), None)
    if private:
        findings.append(
            {
                "type": "self_perception",
                "title": "自信的小反差",
                "description": "这次自己的直觉和朋友的印象碰出了小火花。",
                "evidence_ids": [private["id"]],
            }
        )
    return {
        "group_summary": {
            "headline": "朋友的直觉，藏着你们的默契",
            "description": "这局的共识和小分歧，都可以成为下一次聊天的开场白。",
            "evidence_ids": [c["id"], d["id"]],
        },
        "participant_results": roles,
        "interesting_findings": findings,
        "share_text": "测了朋友眼中的我们，下一次聚会又有新的聊天开场白了。",
        "share_evidence_ids": [c["id"], d["id"]],
    }


class FakeAnalystProvider:
    configured = True
    model = "test-analyst"

    def __init__(self, mutation=None, delay=0.04, error=None):
        self.calls = []
        self.schemas = []
        self.prompts = []
        self.mutation = mutation
        self.delay = delay
        self.error = error

    async def generate(self, prompt, payload, schema):
        self.calls.append(copy.deepcopy(payload))
        self.schemas.append(copy.deepcopy(schema))
        self.prompts.append(prompt)
        await asyncio.sleep(self.delay)
        if self.error:
            raise self.error
        facts = payload["result_facts"]
        data = valid_analysis(facts)
        if self.mutation:
            self.mutation(data, facts)
        assert schema["title"] == "AnonymousResultAnalysis"
        for person, variant in zip(
            facts["participants"],
            schema["properties"]["participant_results"]["items"]["anyOf"],
        ):
            props = variant["properties"]
            assert props["participant_id"]["enum"] == [person["participant_id"]]
            public = {
                e["id"]
                for e in facts["evidence"]
                if e["participant_id"] == person["participant_id"] and not e["private"]
            }
            owned = {
                e["id"]
                for e in facts["evidence"]
                if e["participant_id"] == person["participant_id"]
            }
            assert set(props["highlights"]["items"]["enum"]) == public
            assert set(props["fun_fact_evidence_ids"]["items"]["enum"]) == owned
        return ProviderResponse(data, self.model, 321, 123)


@pytest.fixture
def setup(tmp_path):
    engine = make_engine(f"sqlite:///{tmp_path / 'analysis.db'}")
    factory = sessionmaker(engine, expire_on_commit=False)
    provider = FakeAnalystProvider()
    analyst = ResultAnalyst(provider, timeout=0.5)
    with TestClient(create_app(engine, factory, analyst=analyst)) as client:
        yield client, factory, provider, analyst
    engine.dispose()


def finish_game(client, n=3, unanimous=False, self_only=False):
    host = client.post(
        "/api/rooms", json={"title": "朋友创业局", "nickname": "小王"}
    ).json()
    rid = host["room"]["id"]
    players = [host] + [
        client.post(f"/api/rooms/{rid}/participants", json={"nickname": name}).json()
        for name in ["小李", "小张", "小陈", "小赵", "小孙"][: n - 1]
    ]
    auth = {"Authorization": "Bearer " + host["session_token"]}
    started = client.post(f"/api/rooms/{rid}/start", headers=auth).json()
    qs = started["questions"]
    for pi, p in enumerate(players):
        for qi, q in enumerate(qs):
            target = (
                pi
                if self_only
                else 0
                if unanimous or qi == 0
                else pi
                if qi == 1
                else (0 if pi == 1 else 1)
                if qi == 2
                else (pi + qi) % n
            )
            response = client.post(
                f"/api/rooms/{rid}/answers",
                headers={"Authorization": "Bearer " + p["session_token"]},
                json={
                    "question_id": q["id"],
                    "target_participant_id": players[target]["room"]["me"]["id"],
                },
            )
            assert response.status_code == 200, response.text
    return rid, auth, players, qs, response.json()


def wait_analysis(client, rid, auth, status=None):
    for _ in range(150):
        result = client.get(f"/api/rooms/{rid}/result", headers=auth).json()
        if result["analysis"]["status"] in {"completed", "failed"}:
            if status:
                assert result["analysis"]["status"] == status, result
            return result
        time.sleep(0.01)
    raise AssertionError("analysis did not reach a terminal state")


def test_aggregate_facts_one_call_and_anonymous_results(setup):
    client, factory, provider, _ = setup
    rid, auth, _players, qs, last = finish_game(client)
    assert last["status"] == "ANALYZING"
    result = wait_analysis(client, rid, auth, "completed")
    assert len(provider.calls) == 1
    payload = provider.calls[0]
    assert set(payload) == {"result_facts"}
    assert not any(
        word in json.dumps(payload)
        for word in ('"voter_id"', '"choices"', '"target_participant_id"')
    )
    facts = payload["result_facts"]
    assert sum(p["total_votes_received"] for p in facts["participants"]) == 24
    assert facts["highest_consensus"]["votes"] == 3
    assert qs[0]["id"] in facts["unanimous_questions"]
    for p in facts["participants"]:
        assert not {
            "votes_from_others",
            "self_votes",
            "self_other_differences",
        }.intersection(p)
    assert all(not e["private"] for e in facts["evidence"])
    assert len(result["analysis"]["data"]["participant_results"]) == 3
    assert "票" in result["analysis"]["data"]["participant_results"][0]["highlights"][0]
    assert "choices" not in result["biggest_disagreement"]
    for _ in range(4):
        client.get(f"/api/rooms/{rid}/result", headers=auth)
    assert len(provider.calls) == 1
    assert (
        client.get(f"/api/rooms/{rid}/result", headers={"Cookie": ""}).status_code
        == 401
    )
    assert (
        client.post(
            f"/api/rooms/{rid}/analysis/retry", headers={"Cookie": ""}
        ).status_code
        == 401
    )
    public = client.get(f"/api/rooms/{rid}/share").json()
    for word in (
        '"choices"',
        '"voter_id"',
        '"fun_fact"',
        '"self_perception"',
        '"result_facts"',
    ):
        assert word not in json.dumps(public)
    assert public["questions"] == []
    assert len(public["analysis"]["data"]["participant_results"]) == 3
    with factory() as db:
        job = db.scalar(select(ResultAnalysis))
        assert job.status == "completed" and job.attempt_count == 1
        assert job.input_tokens == 321 and job.output_tokens == 123
        assert db.get(Room, rid).status == "FINISHED"
        stored = db.get(ResultFactsRecord, rid).data
        assert any(e["private"] for e in stored["evidence"])
        assert (
            stored["participants"][0]["total_votes_received"]
            == facts["participants"][0]["total_votes_received"]
        )


@pytest.mark.parametrize(
    "mutation",
    [
        "unknown_player",
        "duplicate_player",
        "missing_player",
        "wrong_evidence",
        "other_person_evidence",
        "unsafe",
        "private_summary",
        "wrong_finding_kind",
        "invalid_structure",
    ],
)
def test_invalid_analysis_falls_back_without_changing_statistics(setup, mutation):
    client, factory, provider, _ = setup

    def mutate(data, facts):
        if mutation == "unknown_player":
            data["participant_results"][0]["participant_id"] = "invented"
        elif mutation == "duplicate_player":
            data["participant_results"][0] = copy.deepcopy(
                data["participant_results"][1]
            )
        elif mutation == "missing_player":
            data["participant_results"].pop()
        elif mutation == "wrong_evidence":
            data["participant_results"][0]["highlights"] = ["no-such-fact"]
        elif mutation == "other_person_evidence":
            data["participant_results"][0]["highlights"] = data["participant_results"][
                1
            ]["highlights"]
        elif mutation == "unsafe":
            data["participant_results"][0]["summary"] = "你有人格障碍。"
        elif mutation == "private_summary":
            data["group_summary"]["evidence_ids"] = ["private-fact-not-in-payload"]
        elif mutation == "wrong_finding_kind":
            data["interesting_findings"][0]["evidence_ids"] = data[
                "interesting_findings"
            ][1]["evidence_ids"]
        elif mutation == "invalid_structure":
            data.pop("share_text")

    provider.mutation = mutate
    rid, auth, *_ = finish_game(client)
    result = wait_analysis(client, rid, auth, "failed")
    assert result["analysis"]["error_code"] == "validation_failed"
    assert result["room_status"] == "FINISHED"
    assert sum(p["total_votes"] for p in result["participants"]) == 24
    assert len(provider.calls) == 1
    with factory() as db:
        assert db.scalar(select(func.count()).select_from(Answer)) == 24


@pytest.mark.parametrize("error", ["timeout", "connection_failed", "refused"])
def test_provider_failure_is_terminal_fallback(setup, error):
    client, _, provider, analyst = setup
    if error == "timeout":
        provider.delay, analyst.timeout = 0.1, 0.01
    else:
        provider.error = ProviderError(error)
    rid, auth, *_ = finish_game(client)
    result = wait_analysis(client, rid, auth, "failed")
    assert result["analysis"]["error_code"] == error
    assert result["room_status"] == "FINISHED"


def test_concurrent_retry_claims_one_job_and_success_survives_restart(setup):
    client, factory, provider, _ = setup
    provider.error = ProviderError("connection_failed")
    rid, auth, *_ = finish_game(client)
    wait_analysis(client, rid, auth, "failed")
    provider.error = None
    provider.delay = 0.15
    with ThreadPoolExecutor(max_workers=5) as pool:
        responses = list(
            pool.map(
                lambda _: client.post(f"/api/rooms/{rid}/analysis/retry", headers=auth),
                range(5),
            )
        )
    assert all(r.status_code == 202 for r in responses)
    expected = wait_analysis(client, rid, auth, "completed")
    assert len(provider.calls) == 2
    assert (
        client.post(f"/api/rooms/{rid}/analysis/retry", headers=auth).json()["status"]
        == "completed"
    )
    other = FakeAnalystProvider()
    with TestClient(
        create_app(factory.kw["bind"], factory, analyst=ResultAnalyst(other, 0.5))
    ) as restarted:
        assert (
            restarted.get(f"/api/rooms/{rid}/result", headers=auth).json() == expected
        )
    assert other.calls == []


def test_expired_processing_lease_finishes_without_repeating_model_call(setup):
    client, factory, provider, _ = setup
    rid, auth, *_ = finish_game(client)
    wait_analysis(client, rid, auth, "completed")
    with factory.begin() as db:
        job = db.scalar(select(ResultAnalysis))
        job.status = "processing"
        job.lease_token = str(uuid4())
        job.lease_expires_at = int(time.time()) - 1
        db.get(Room, rid).status = "ANALYZING"
    result = wait_analysis(client, rid, auth, "failed")
    assert result["analysis"]["error_code"] == "interrupted"
    assert len(provider.calls) == 1


@pytest.mark.parametrize("n", [2, 6])
def test_variable_people_unanimity_and_zero_votes(setup, n):
    client, _, provider, _ = setup
    rid, auth, *_ = finish_game(client, n, unanimous=True)
    result = wait_analysis(client, rid, auth, "completed")
    assert len(provider.calls) == 1
    facts = provider.calls[0]["result_facts"]
    assert len(facts["unanimous_questions"]) == 8
    assert all(q["entropy"] == 0 for q in facts["question_results"])
    assert all(not p["top_questions"] for p in facts["participants"][1:])
    assert len(result["analysis"]["data"]["participant_results"]) == n


def test_sqlite_status_migration_preserves_votes_and_foreign_keys(tmp_path):
    engine = make_engine(f"sqlite:///{tmp_path / 'old.db'}")
    old_ddl = str(CreateTable(Room.__table__).compile(dialect=engine.dialect)).replace(
        ",'ANALYZING'", ""
    )
    with engine.begin() as con:
        con.exec_driver_sql(old_ddl)
    Base.metadata.create_all(engine)
    factory = sessionmaker(engine, expire_on_commit=False)
    with factory.begin() as db:
        g = Game(title="原房间")
        db.add(g)
        db.flush()
        r = Room(game_id=g.id, room_code="TESTOLD1", status="FINISHED")
        db.add(r)
        db.flush()
        p = Participant(
            room_id=r.id,
            nickname="小王",
            is_host=True,
            status="FINISHED",
            token_hash="a" * 64,
        )
        db.add(p)
        db.flush()
        r.host_participant_id = p.id
        q = Question(game_id=g.id, content="谁最可能突然创业？", order=1)
        db.add(q)
        db.flush()
        db.add(
            Answer(
                room_id=r.id,
                question_id=q.id,
                voter_participant_id=p.id,
                target_participant_id=p.id,
            )
        )
        db.add(Result(room_id=r.id, data={"title": "旧结果"}))
        rid = r.id
    migrate(engine)
    migrate(engine)
    with factory.begin() as db:
        assert db.scalar(select(func.count()).select_from(Answer)) == 1
        assert db.get(Result, rid).data == {"title": "旧结果"}
        assert db.get(Room, rid).host_participant_id == p.id
        db.get(Room, rid).status = "ANALYZING"
    with engine.connect() as con:
        assert con.exec_driver_sql("PRAGMA foreign_keys").scalar() == 1
        assert con.exec_driver_sql("PRAGMA foreign_key_check").fetchall() == []
    engine.dispose()


def test_valid_people_count_question_ordinal_and_numeric_highlight_are_supported(setup):
    client, _, provider, _ = setup

    def mutate(data, facts):
        data["group_summary"]["description"] = "三个人的投票，大家一致把票投给了小王。"
        data["participant_results"][0]["summary"] = "第一题的投票留下了你的高光。"

    provider.mutation = mutate
    rid, auth, *_ = finish_game(client)
    assert wait_analysis(client, rid, auth, "completed")["analysis"]["data"] is not None


@pytest.mark.parametrize("votes", ["99", "九十九", "一百", "９９", "-1", "负一"])
def test_invented_vote_sentence_is_removed_without_losing_other_analysis(setup, votes):
    client, _, provider, _ = setup

    def mutate(data, facts):
        data["participant_results"][0]["summary"] = (
            f"你获得了{votes}票。你的亮点藏在这一局的场景里。"
        )

    provider.mutation = mutate
    rid, auth, *_ = finish_game(client)
    result = wait_analysis(client, rid, auth, "completed")
    analysis = result["analysis"]["data"]
    assert (
        analysis["participant_results"][0]["summary"] == "你的亮点藏在这一局的场景里。"
    )
    assert len(analysis["participant_results"]) == 3
    assert analysis["participant_results"][1]["role_name"] == "朋友局显眼包"
    assert sum(p["total_votes"] for p in result["participants"]) == 24
    assert len(provider.calls) == 1


def test_result_events_are_deduplicated_and_validate_event_types(setup):
    client, factory, _, _ = setup
    rid, auth, *_ = finish_game(client)
    wait_analysis(client, rid, auth, "completed")
    body = {"event_id": str(uuid4()), "event_type": "share_text_copied"}
    for _ in range(2):
        assert client.post(f"/api/rooms/{rid}/events", json=body).status_code == 202
    assert (
        client.post(
            f"/api/rooms/{rid}/events", json={**body, "event_type": "raw_answers"}
        ).status_code
        == 422
    )
    with factory() as db:
        assert db.scalar(select(func.count()).select_from(ResultEvent)) == 1


def test_self_votes_cannot_be_described_as_support_from_others(setup):
    client, _, provider, _ = setup

    def mutate(data, facts):
        data["participant_results"][1]["summary"] = "你拥有不容忽视的群众基础。"

    provider.mutation = mutate
    rid, auth, *_ = finish_game(client, n=2, unanimous=True)
    result = wait_analysis(client, rid, auth, "completed")
    assert (
        "群众基础"
        not in result["analysis"]["data"]["participant_results"][1]["summary"]
    )
    assert (
        result["analysis"]["data"]["participant_results"][0]["role_name"]
        == "朋友局显眼包"
    )


def test_analysis_contract_binds_finding_types_and_private_evidence(setup):
    client, _, provider, _ = setup
    rid, auth, *_ = finish_game(client, n=2)
    wait_analysis(client, rid, auth, "completed")
    facts = provider.calls[0]["result_facts"]
    schema = provider.schemas[0]
    people = schema["properties"]["participant_results"]
    assert people["minItems"] == people["maxItems"] == 2
    variants = schema["properties"]["interesting_findings"]["items"]["anyOf"]
    by_kind = {
        v["properties"]["type"]["enum"][0]: v["properties"]["evidence_ids"]["items"][
            "enum"
        ]
        for v in variants
    }
    private_ids = {e["id"] for e in facts["evidence"] if e["private"]}
    assert not private_ids
    assert "self_perception" not in by_kind
    for kind, allowed in by_kind.items():
        if kind != "self_perception":
            assert not private_ids.intersection(allowed)
        if kind in {"consensus", "disagreement", "self_perception"}:
            assert set(allowed) == {
                e["id"] for e in facts["evidence"] if e["kind"] == kind
            }
    rules = json.loads(provider.prompts[0].rsplit("\n", 1)[1])
    assert rules["interesting_findings.type -> evidence_ids"] == by_kind
    assert [p["participant_id"] for p in rules["participant_results"]] == [
        p["participant_id"] for p in facts["participants"]
    ]
    assert len(provider.calls) == 1
