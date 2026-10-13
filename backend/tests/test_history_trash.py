# ruff: noqa: F811
from datetime import datetime

from app.migrations import migrate
from app.models import (
    Answer,
    Game,
    HiddenHistoryRecord,
    Participant,
    Question,
    Result,
    Room,
)
from app.service import transaction
from fastapi.testclient import TestClient
from sqlalchemy import func, inspect, select
from test_auth import anonymous_game, login, setup  # noqa: F401


def test_trash_restore_and_permanent_delete_are_owned_and_preserve_game_data(setup):
    client, factory, google, _, app = setup
    rid, host, guest, _ = anonymous_game(client, app)
    user = login(client, google)
    history = client.get("/api/me/history").json()
    game_id = history["created"][0]["game_id"]
    pid = host["room"]["me"]["id"]
    tables = [Game, Room, Participant, Question, Answer, Result]
    with factory() as db:
        before = [
            db.scalar(select(func.count()).select_from(table)) for table in tables
        ]
    credits = client.get("/api/billing").json()
    stranger = TestClient(app, follow_redirects=False)
    assert stranger.get("/api/me/trash").status_code == 401
    for action in ("restore", "delete"):
        assert (
            stranger.post(f"/api/me/history/created/{game_id}/{action}").status_code
            == 401
        )
    login(stranger, google, "stranger")
    assert stranger.get("/api/me/trash").json()["records"] == []
    for action in ("restore", "delete"):
        assert (
            stranger.post(f"/api/me/history/created/{game_id}/{action}").status_code
            == 404
        )
        assert (
            client.post(f"/api/me/history/unknown/{game_id}/{action}").status_code
            == 404
        )
    assert client.post(f"/api/me/history/created/{game_id}/delete").status_code == 404
    for section, record_id in (("created", game_id), ("joined", pid), ("results", pid)):
        for _ in range(2):
            assert (
                client.post(f"/api/me/history/{section}/{record_id}/hide").status_code
                == 200
            )
    trash = client.get("/api/me/trash").json()
    assert trash["total"] == 3
    assert {row["section"] for row in trash["records"]} == {
        "created",
        "joined",
        "results",
    }
    assert all(
        datetime.fromisoformat(row["removed_at"]).utcoffset().total_seconds() == 0
        for row in trash["records"]
    )
    assert client.get("/api/me/history").json()["trash_count"] == 3
    for _ in range(2):
        assert client.post(f"/api/me/history/joined/{pid}/restore").json() == {
            "restored": True,
            "section": "joined",
        }
    updated = client.get("/api/me/history").json()
    assert updated["counts"] == {"created": 0, "joined": 1, "results": 0}
    assert updated["trash_count"] == 2
    assert updated["created_total"] == 1
    for _ in range(2):
        assert client.post(f"/api/me/history/created/{game_id}/delete").json() == {
            "deleted": True
        }
    assert client.post(f"/api/me/history/created/{game_id}/restore").status_code == 409
    # A replayed move request cannot resurrect a permanently removed record.
    assert client.post(f"/api/me/history/created/{game_id}/hide").status_code == 200
    assert client.get("/api/me/trash").json()["total"] == 1
    assert client.get("/api/me/history").json()["created"] == []
    assert client.get(f"/api/rooms/{rid}/result").status_code == 200
    assert guest.get(f"/api/rooms/{rid}/share").status_code == 200
    assert client.get("/api/billing").json() == credits
    with factory() as db:
        assert [
            db.scalar(select(func.count()).select_from(table)) for table in tables
        ] == before
        assert db.get(
            HiddenHistoryRecord,
            (
                user["id"],
                "created",
                game_id,
            ),
        ).deleted_at
    device = TestClient(app, follow_redirects=False)
    login(device, google)
    assert device.get("/api/me/trash").json()["total"] == 1
    assert len(device.get("/api/me/history").json()["played"]) == 1
    for other in (guest, stranger, device):
        other.close()


def test_trash_pagination_and_old_visibility_migration(setup):
    client, factory, google, _, _ = setup
    user = login(client, google)
    ids = []
    with transaction(factory) as db:
        for index in range(14):
            game = Game(title=f"Old removed game {index}", creator_user_id=user["id"])
            db.add(game)
            db.flush()
            ids.append(game.id)
            db.add(
                HiddenHistoryRecord(
                    user_id=user["id"], section="created", record_id=game.id
                )
            )
    engine = factory.kw["bind"]
    # Simulate the old table without deleted_at, retaining all removed records.
    with engine.begin() as connection:
        connection.exec_driver_sql(
            "CREATE TABLE old_history AS SELECT user_id, section, record_id, created_at FROM hidden_history_records"
        )
        connection.exec_driver_sql("DROP TABLE hidden_history_records")
        connection.exec_driver_sql(
            "CREATE TABLE hidden_history_records (user_id VARCHAR(36) NOT NULL REFERENCES users(id), section VARCHAR(16) NOT NULL, record_id VARCHAR(36) NOT NULL, created_at TIMESTAMP NOT NULL, PRIMARY KEY (user_id, section, record_id))"
        )
        connection.exec_driver_sql(
            "INSERT INTO hidden_history_records SELECT * FROM old_history"
        )
        connection.exec_driver_sql("DROP TABLE old_history")
    migrate(engine)
    migrate(engine)
    assert "deleted_at" in {
        column["name"]
        for column in inspect(engine).get_columns("hidden_history_records")
    }
    first = client.get("/api/me/trash").json()
    second = client.get("/api/me/trash?page=2").json()
    assert len(first["records"]) == 12 and first["has_more"]
    assert len(second["records"]) == 2 and not second["has_more"]
    assert first["total"] == second["total"] == 14
    assert {row["record_id"] for row in first["records"]}.isdisjoint(
        {row["record_id"] for row in second["records"]}
    )
    assert client.post(f"/api/me/history/created/{ids[0]}/restore").status_code == 200
    assert client.get("/api/me/history").json()["created"][0]["game_id"] == ids[0]
    for page in (0, -1, 10001):
        assert client.get(f"/api/me/trash?page={page}").status_code == 422
