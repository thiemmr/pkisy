import time
from collections import Counter
from concurrent.futures import ThreadPoolExecutor

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select
from sqlalchemy.orm import sessionmaker

from app.database import make_engine
from app.main import create_app
from app.models import Answer, Participant, Result, Room, Question


@pytest.fixture
def setup(tmp_path):
    engine = make_engine(f"sqlite:///{tmp_path / 'test.db'}")
    factory = sessionmaker(engine, expire_on_commit=False)
    app = create_app(engine, factory)
    with TestClient(app) as client:
        yield client, factory, engine
    engine.dispose()


def create(client, name="小王", token=None):
    body = {"title": "朋友快乐局", "nickname": name}
    if token:
        body["session_token"] = token
    response = client.post("/api/rooms", json=body)
    assert response.status_code == 201, response.text
    return response.json()


def join(client, rid, name, token=None):
    body = {"nickname": name}
    if token:
        body["session_token"] = token
    response = client.post(f"/api/rooms/{rid}/participants", json=body)
    assert response.status_code == 201, response.text
    return response.json()


def auth(player):
    return {"Authorization": "Bearer " + player["session_token"]}


def submit(client, rid, p, q, target):
    response = client.post(
        f"/api/rooms/{rid}/answers",
        headers=auth(p),
        json={"question_id": q, "target_participant_id": target},
    )
    if response.status_code == 200 and response.json()["status"] == "ANALYZING":
        for _ in range(100):
            if client.get(f"/api/rooms/{rid}").json()["status"] == "FINISHED":
                break
            time.sleep(0.01)
    return response


def private_questions(factory, player):
    # Test-only DB access: waiting API intentionally does not reveal questions.
    with factory() as db:
        room = db.get(Room, player["room"]["id"])
        return [
            {"id": q.id, "content": q.content, "order": q.order}
            for q in db.scalars(
                select(Question)
                .where(Question.game_id == room.game_id)
                .order_by(Question.order)
            )
        ]


def test_complete_four_player_flow_and_events(setup):
    client, factory, _ = setup
    host = create(client)
    rid = host["room"]["id"]
    questions = private_questions(factory, host)
    assert len(questions) == len({q["content"] for q in questions}) == 8
    players = [host]
    with client.websocket_connect(f"/ws/rooms/{rid}") as ws:
        assert ws.receive_json()["type"] == "room_snapshot"
        for name in ["小李", "小张", "小陈"]:
            players.append(join(client, rid, name))
            event = ws.receive_json()
            assert event["type"] == "participant_joined"
            assert "me" not in event["room"]
        assert (
            client.post(f"/api/rooms/{rid}/start", headers=auth(host)).status_code
            == 200
        )
        assert ws.receive_json()["type"] == "game_started"
        targets = [p["room"]["me"]["id"] for p in players]
        totals = Counter()
        for pi, p in enumerate(players):
            for qi, q in enumerate(questions):
                target = (
                    targets[0]
                    if qi == 0
                    else targets[pi]
                    if qi == 1
                    else targets[[0, 0, 1, 2][pi]]
                )
                totals[target] += 1
                response = submit(client, rid, p, q["id"], target)
                assert response.status_code == 200, response.text
                event = ws.receive_json()
                assert event["type"] == "answer_submitted"
                assert all(
                    "answers" not in player for player in event["room"]["participants"]
                )
                assert "me" not in event["room"]
            assert ws.receive_json()["type"] == "participant_finished"
            state = client.get(f"/api/rooms/{rid}", headers=auth(p)).json()
            assert len(state["me"]["answers"]) == 8
            if pi < 3:
                assert state["status"] == "PLAYING"
                assert state["finished_count"] == pi + 1
            else:
                calculating = ws.receive_json()
                assert calculating["type"] == "game_calculating"
                assert calculating["room"]["status"] == "CALCULATING"
                assert ws.receive_json()["type"] == "game_analyzing"
                assert ws.receive_json()["type"] == "game_finished"
                assert state["status"] == "FINISHED"
    result = client.get(f"/api/rooms/{rid}/result", headers=auth(host)).json()
    assert result["summary_names"] == ["小王"]
    assert result["highest_consensus"]["max_votes"] == 4
    assert result["biggest_disagreement"]["question_id"] == questions[1]["id"]
    assert result["biggest_disagreement"]["entropy"] == 2
    assert len(result["biggest_disagreement"]["winner_ids"]) == 4
    assert sum(p["total_votes"] for p in result["participants"]) == 32
    assert {
        p["participant_id"]: p["total_votes"] for p in result["participants"]
    } == totals
    assert all(sum(c["votes"] for c in q["counts"]) == 4 for q in result["questions"])
    with factory() as db:
        assert db.scalar(select(func.count()).select_from(Answer)) == 32
        assert db.get(Result, rid)
        assert db.scalar(select(Answer)).created_at


def test_host_authorization_and_minimum_players(setup):
    client, factory, _ = setup
    host = create(client)
    rid = host["room"]["id"]
    assert (
        client.post(f"/api/rooms/{rid}/start", headers={"Cookie": ""}).status_code
        == 401
    )
    assert client.post(f"/api/rooms/{rid}/start", headers=auth(host)).status_code == 409
    guest = join(client, rid, "朋友")
    assert (
        client.post(f"/api/rooms/{rid}/start", headers=auth(guest)).status_code == 403
    )
    assert (
        client.get(
            f"/api/rooms/{rid}", headers={"Authorization": "Bearer fake"}
        ).status_code
        == 401
    )
    assert client.get(f"/api/rooms/{rid}/result", headers=auth(host)).status_code == 409


def test_capacity_and_duplicate_nickname(setup):
    client, factory, _ = setup
    host = create(client)
    rid = host["room"]["id"]
    assert (
        client.post(
            f"/api/rooms/{rid}/participants", json={"nickname": "小王"}
        ).status_code
        == 409
    )
    for i in range(19):
        join(client, rid, f"朋友{i}")
    assert (
        client.post(
            f"/api/rooms/{rid}/participants", json={"nickname": "第二十一人"}
        ).status_code
        == 409
    )
    assert len(client.get(f"/api/rooms/{rid}").json()["participants"]) == 20


@pytest.mark.parametrize("playing", [False, True])
def test_host_leaving_ends_room_without_transferring_host(setup, playing):
    client, factory, _ = setup
    host = create(client)
    rid = host["room"]["id"]
    guest = join(client, rid, "朋友")
    if playing:
        assert (
            client.post(f"/api/rooms/{rid}/start", headers=auth(host)).status_code
            == 200
        )
    before = client.get("/api/billing").json()
    with client.websocket_connect(f"/ws/rooms/{rid}") as ws:
        ws.receive_json()
        assert (
            client.post(f"/api/rooms/{rid}/leave", headers=auth(host)).status_code
            == 200
        )
        event = ws.receive_json()
        assert event["type"] == "game_ended"
    state = client.get(f"/api/rooms/{rid}", headers=auth(guest)).json()
    assert state["status"] == "CANCELLED"
    assert not state["me"]["is_host"]
    assert state["host_participant_id"] == host["room"]["me"]["id"]
    assert len(state["participants"]) == 2
    assert not state["questions"]
    assert (
        client.post(f"/api/rooms/{rid}/start", headers=auth(guest)).status_code == 403
    )
    assert client.post(f"/api/rooms/{rid}/start", headers=auth(host)).status_code == 409
    assert (
        client.post(
            f"/api/rooms/{rid}/participants", json={"nickname": "新朋友"}
        ).status_code
        == 409
    )
    question = private_questions(factory, host)[0]
    assert (
        submit(client, rid, guest, question["id"], state["me"]["id"]).status_code == 409
    )
    assert (
        client.post(f"/api/rooms/{rid}/leave", headers=auth(host)).json()["version"]
        == state["version"]
    )
    assert client.get("/api/billing").json() == before
    with factory() as db:
        assert db.get(Result, rid) is None


def test_non_host_can_leave_waiting_room_without_ending_game(setup):
    client, _, _ = setup
    host = create(client)
    rid = host["room"]["id"]
    guest = join(client, rid, "朋友")
    assert (
        client.post(f"/api/rooms/{rid}/leave", headers=auth(guest)).status_code == 200
    )
    state = client.get(f"/api/rooms/{rid}", headers=auth(host)).json()
    assert state["status"] == "WAITING"
    assert state["me"]["is_host"]
    newcomer = join(client, rid, "新朋友")
    assert not newcomer["room"]["me"]["is_host"]


def test_locked_roster_and_answer_validation(setup):
    client, factory, _ = setup
    host = create(client)
    rid = host["room"]["id"]
    guest = join(client, rid, "朋友")
    # Use an independent visitor for the unrelated room; this test checks
    # room ownership and answer validation, not the one-game guest quota.
    other_client = TestClient(client.app)
    try:
        other = create(other_client, "别的房间")
    finally:
        other_client.close()
    qs = private_questions(factory, host)
    host_id = host["room"]["me"]["id"]
    assert submit(client, rid, host, qs[0]["id"], host_id).status_code == 409
    client.post(f"/api/rooms/{rid}/start", headers=auth(host))
    assert (
        client.post(
            f"/api/rooms/{rid}/participants", json={"nickname": "迟到"}
        ).status_code
        == 409
    )
    assert (
        client.post(f"/api/rooms/{rid}/leave", headers=auth(guest)).status_code == 409
    )
    assert submit(client, rid, host, qs[1]["id"], host_id).status_code == 422
    assert (
        submit(
            client, rid, host, private_questions(factory, other)[0]["id"], host_id
        ).status_code
        == 422
    )
    assert (
        submit(client, rid, host, qs[0]["id"], other["room"]["me"]["id"]).status_code
        == 422
    )
    assert submit(client, rid, other, qs[0]["id"], host_id).status_code == 401
    assert submit(client, rid, host, qs[0]["id"], host_id).status_code == 200
    assert submit(client, rid, host, qs[0]["id"], host_id).status_code == 200
    guest_id = client.get(f"/api/rooms/{rid}").json()["participants"][1]["id"]
    assert submit(client, rid, host, qs[0]["id"], guest_id).status_code == 409


def test_idempotent_create_and_join(setup):
    client, factory, _ = setup
    host = create(client, token="a" * 64)
    assert create(client, token="a" * 64)["room"]["id"] == host["room"]["id"]
    rid = host["room"]["id"]
    p = join(client, rid, "朋友", token="b" * 64)
    again = join(client, rid, "朋友", token="b" * 64)
    assert again["room"]["me"]["id"] == p["room"]["me"]["id"]
    assert len(again["room"]["participants"]) == 2


def test_simultaneous_last_answers_and_retry(setup):
    client, factory, _ = setup
    host = create(client)
    rid = host["room"]["id"]
    guest = join(client, rid, "朋友")
    client.post(f"/api/rooms/{rid}/start", headers=auth(host))
    qs = private_questions(factory, host)
    target = host["room"]["me"]["id"]
    for p in [host, guest]:
        for q in qs[:-1]:
            assert submit(client, rid, p, q["id"], target).status_code == 200
    with ThreadPoolExecutor(max_workers=4) as pool:
        responses = list(
            pool.map(
                lambda p: submit(client, rid, p, qs[-1]["id"], target),
                [host, guest, host, guest],
            )
        )
    assert all(r.status_code == 200 for r in responses)
    with factory() as db:
        assert db.get(Room, rid).status == "FINISHED"
        assert db.scalar(select(func.count()).select_from(Answer)) == 16
        assert db.scalar(select(func.count()).select_from(Result)) == 1


def test_concurrent_joins_do_not_exceed_capacity(setup):
    client, factory, _ = setup
    host = create(client)
    rid = host["room"]["id"]
    with ThreadPoolExecutor(max_workers=8) as pool:
        responses = list(
            pool.map(
                lambda i: client.post(
                    f"/api/rooms/{rid}/participants", json={"nickname": f"朋友{i}"}
                ),
                range(24),
            )
        )
    assert sum(r.status_code == 201 for r in responses) == 19
    assert sum(r.status_code == 409 for r in responses) == 5
    assert len(client.get(f"/api/rooms/{rid}").json()["participants"]) == 20


def test_restart_recovers_calculation_and_persists_results(setup):
    client, factory, engine = setup
    host = create(client)
    rid = host["room"]["id"]
    guest = join(client, rid, "朋友")
    client.post(f"/api/rooms/{rid}/start", headers=auth(host))
    for p in [host, guest]:
        for q in private_questions(factory, host):
            submit(client, rid, p, q["id"], host["room"]["me"]["id"])
    expected = client.get(f"/api/rooms/{rid}/result", headers=auth(host)).json()
    with factory.begin() as db:
        db.delete(db.get(Result, rid))
        db.get(Room, rid).status = "CALCULATING"
    with TestClient(create_app(engine, factory)) as restarted:
        assert (
            restarted.get(f"/api/rooms/{rid}/result", headers=auth(host)).json()
            == expected
        )
        assert (
            len(
                restarted.get(f"/api/rooms/{rid}", headers=auth(host)).json()["me"][
                    "answers"
                ]
            )
            == 8
        )


@pytest.mark.parametrize(
    "body",
    [
        {"title": " ", "nickname": "王"},
        {"title": "游戏", "nickname": " "},
        {"title": "游戏", "nickname": "x" * 21},
        {"title": "游戏", "nickname": "王", "game_mode": "unknown"},
    ],
)
def test_input_validation(setup, body):
    client, factory, _ = setup
    assert client.post("/api/rooms", json=body).status_code == 422


def test_unknown_room(setup):
    client, factory, _ = setup
    assert client.get("/api/rooms/missing").status_code == 404
