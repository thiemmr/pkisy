import copy
import json
from concurrent.futures import ThreadPoolExecutor

import pytest
from app.answer_privacy import PRIVATE_KEYS
from app.models import Answer, Result, ResultAnalysis, ResultFactsRecord, Room
from sqlalchemy import func, select
from test_analysis import finish_game, wait_analysis
from test_analysis import setup as _vote_setup_fixture
from test_game import auth
from test_multi_modes import await_result, choose, create_mode, finish_knows, start
from test_multi_modes import setup as _mode_setup_fixture

vote_setup = _vote_setup_fixture
mode_setup = _mode_setup_fixture


def keys(value):
    if isinstance(value, dict):
        return set(value).union(*(keys(v) for v in value.values()))
    if isinstance(value, list):
        return set().union(*(keys(v) for v in value))
    return set()


def test_anonymous_api_and_model_payload_hide_all_attribution(vote_setup):
    client, factory, provider, _ = vote_setup
    rid, host_auth, players, _, _ = finish_game(client)
    result = wait_analysis(client, rid, host_auth, "completed")
    expected_totals = result["participants"]
    # Inject a legacy nested projection to prove read-time filtering, not just
    # the new calculation path or frontend visibility, protects existing rooms.
    with factory.begin() as db:
        record = db.get(Result, rid)
        data = copy.deepcopy(record.data)
        for row in [
            *data["questions"],
            data["highest_consensus"],
            *data["highest_consensus_ties"],
            data["biggest_disagreement"],
            *data["biggest_disagreement_ties"],
        ]:
            row["choices"] = [
                {"voter_id": "private-voter", "target_id": "private-target"}
            ]
            row["self_votes"] = 1
        record.data = data
        assert db.scalar(select(func.count()).select_from(Answer)) == 24
        assert any(
            e["private"] for e in db.get(ResultFactsRecord, rid).data["evidence"]
        )
    for p in players:
        data = client.get(f"/api/rooms/{rid}/result", headers=auth(p)).json()
        assert not PRIVATE_KEYS.intersection(keys(data))
        assert data["participants"] == expected_totals
        assert data["answer_privacy"]["answer_visibility"] == "anonymous"
        assert "private-voter" not in json.dumps(data)
    public = client.get(f"/api/rooms/{rid}/share").json()
    assert not PRIVATE_KEYS.intersection(keys(public))
    assert public["questions"] == []
    payload = provider.calls[0]
    assert not PRIVATE_KEYS.intersection(keys(payload))
    assert all(not e["private"] for e in payload["result_facts"]["evidence"])
    assert len(provider.calls) == 1


@pytest.mark.parametrize(
    "statement",
    [
        "小王投给了小李。",
        "小王 voted for 小李.",
        "小王は小李を選びました。",
        "小王는 小李를 선택했습니다.",
        "小王 picked themselves.",
        "小王は自分に投票しました。",
        "小王는 자신을 선택했습니다.",
    ],
)
def test_commentary_does_not_reveal_choices_in_any_language(vote_setup, statement):
    client, _, provider, _ = vote_setup

    def mutate(data, facts):
        data["group_summary"]["description"] = statement + "本局聚合统计可以继续查看。"

    provider.mutation = mutate
    rid, host_auth, *_ = finish_game(client)
    result = wait_analysis(client, rid, host_auth, "completed")
    assert statement not in json.dumps(result, ensure_ascii=False)
    assert (
        "本局聚合统计可以继续查看。"
        in result["analysis"]["data"]["group_summary"]["description"]
    )
    assert len(result["analysis"]["data"]["participant_results"]) == 3


@pytest.mark.parametrize("mutation", ["fun_fact", "self_perception"])
def test_schema_ignoring_provider_cannot_return_private_fields(vote_setup, mutation):
    client, _, provider, _ = vote_setup

    def mutate(data, facts):
        if mutation == "fun_fact":
            data["participant_results"][0]["fun_fact"] = "PRIVATE_CHOICE"
            data["participant_results"][0]["fun_fact_evidence_ids"] = data[
                "participant_results"
            ][0]["highlights"][:1]
        else:
            data["interesting_findings"][0]["type"] = "self_perception"

    provider.mutation = mutate
    rid, host_auth, *_ = finish_game(client)
    data = wait_analysis(client, rid, host_auth, "failed")
    assert data["analysis"]["error_code"] == "validation_failed"
    assert data["analysis"]["data"] is None
    assert sum(p["total_votes"] for p in data["participants"]) == 24


def test_legacy_commentary_is_quarantined_and_only_explicit_retry_regenerates(
    vote_setup,
):
    client, factory, provider, _ = vote_setup
    rid, host_auth, _, _, _ = finish_game(client)
    before = wait_analysis(client, rid, host_auth, "completed")
    with factory.begin() as db:
        job = db.scalar(select(ResultAnalysis).where(ResultAnalysis.room_id == rid))
        job.analysis_version = "result-analyst-v1"
        job.group_summary = {
            "headline": "OLD_PRIVATE_MARKER",
            "description": "OLD_PRIVATE_MARKER",
        }
        job.status = "processing"
        db.get(Room, rid).status = "ANALYZING"
    client.app.state.analysis_jobs.retire_legacy()
    for _ in range(3):
        data = client.get(f"/api/rooms/{rid}/result", headers=host_auth).json()
        assert data["analysis"]["data"] is None
        assert data["analysis"]["error_code"] == "privacy_updated"
        assert data["room_status"] == "FINISHED"
        assert data["participants"] == before["participants"]
        assert "OLD_PRIVATE_MARKER" not in json.dumps(data)
        shared_analysis = client.get(f"/api/rooms/{rid}/share").json()["analysis"]
        assert shared_analysis["data"] is None
        assert shared_analysis["status"] == "failed"
        assert shared_analysis["error_code"] == "privacy_updated"
    assert len(provider.calls) == 1
    assert (
        client.post(
            f"/api/rooms/{rid}/analysis/retry", headers={"Cookie": ""}
        ).status_code
        == 401
    )
    provider.delay = 0.15
    with ThreadPoolExecutor(max_workers=3) as pool:
        responses = list(
            pool.map(
                lambda _: client.post(
                    f"/api/rooms/{rid}/analysis/retry", headers=host_auth
                ),
                range(3),
            )
        )
    assert all(r.status_code == 202 for r in responses)
    after = wait_analysis(client, rid, host_auth, "completed")
    assert after["participants"] == before["participants"]
    assert len(provider.calls) == 2
    with factory() as db:
        assert db.scalar(select(func.count()).select_from(Answer)) == 24
        assert db.scalar(select(func.count()).select_from(ResultAnalysis)) == 2


def test_knows_me_reveals_nicknamed_answers_only_after_both_finish(mode_setup):
    client, _, _, _ = mode_setup
    rid, players = create_mode(mode_setup, "knows_me")
    assert players[0]["room"]["answer_privacy"]["answer_visibility"] == "attributed"
    qs = start(client, rid, players)
    assert (
        client.get(f"/api/rooms/{rid}/result", headers=auth(players[0])).status_code
        == 409
    )
    finish_knows(client, rid, players, qs)
    data = await_result(client, rid, players[0])
    for p in players:
        view = client.get(f"/api/rooms/{rid}/result", headers=auth(p)).json()
        assert view["questions"] == data["questions"]
        comparisons = view["questions"][0]["comparisons"]
        assert {r["nickname"] for r in comparisons} == {"阿甲", "阿乙"}
        assert all("actual_option" in r and "guessed_option" in r for r in comparisons)
    public = client.get(f"/api/rooms/{rid}/share").json()
    assert not PRIVATE_KEYS.intersection(keys(public))
    assert public["questions"] == []


def test_role_answers_are_private_but_named_profiles_are_visible(mode_setup):
    client, factory, _, analyst = mode_setup
    rid, players = create_mode(mode_setup, "role_test")
    assert players[0]["room"]["answer_privacy"]["answer_visibility"] == "private"
    qs = start(client, rid, players)
    with client.websocket_connect(f"/ws/rooms/{rid}") as ws:
        assert "me" not in ws.receive_json()["room"]
        assert choose(client, rid, players[0], qs[0], "A").status_code == 200
        event = ws.receive_json()
        assert not PRIVATE_KEYS.intersection(keys(event))
    other = client.get(f"/api/rooms/{rid}", headers=auth(players[1])).json()
    assert other["me"]["answers"] == []
    own = client.get(f"/api/rooms/{rid}", headers=auth(players[0])).json()
    assert own["me"]["answers"][0]["selected_option_id"] == "A"
    for i, p in enumerate(players):
        for q in qs[(1 if i == 0 else 0) :]:
            assert choose(client, rid, p, q, "A" if i == 0 else "B").status_code == 200
    result = await_result(client, rid, players[0])
    for view in [
        result,
        client.get(f"/api/rooms/{rid}/result", headers=auth(players[1])).json(),
        client.get(f"/api/rooms/{rid}/share").json(),
    ]:
        assert not PRIVATE_KEYS.intersection(keys(view))
        assert {p["nickname"] for p in view["participants"]} == {"阿甲", "阿乙"}
        assert all(p["dimensions"] for p in view["participants"])
    assert not PRIVATE_KEYS.intersection(keys(analyst.calls[0][1]))
    with factory() as db:
        assert db.scalar(select(func.count()).select_from(Answer)) == 16
