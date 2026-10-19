"""Real OIDC signature checks against a local Google transport; never contact Google or AI."""

import base64
import hashlib
import json
import secrets
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from urllib.parse import parse_qs, urlsplit

import httpx
import jwt
import pytest
from app.ai.analyst import ResultAnalyst
from app.auth import AuthSettings, GoogleOAuth, Identity, safe_return_path
from app.database import make_engine
from app.main import create_app
from app.migrations import migrate
from app.models import (
    AuthSession,
    Game,
    GuestIdentity,
    OAuthAttempt,
    Participant,
    Result,
    Room,
    User,
    as_utc,
)
from app.service import token_hash, transaction
from cryptography.hazmat.primitives.asymmetric import rsa
from fastapi.testclient import TestClient
from sqlalchemy import func, select, text
from sqlalchemy.orm import sessionmaker
from test_analysis import FakeAnalystProvider


class GoogleTransport:
    def __init__(self):
        self.key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
        self.jwk = json.loads(jwt.algorithms.RSAAlgorithm.to_jwk(self.key.public_key()))
        self.jwk.update(kid="test-key", alg="RS256", use="sig")
        self.codes, self.calls, self.token_override = {}, [], None

    def __call__(self, request):
        if request.url.path.endswith("/certs"):
            return httpx.Response(200, json={"keys": [self.jwk]})
        values = {k: v[0] for k, v in parse_qs(request.content.decode()).items()}
        self.calls.append(values)
        challenge = (
            base64.urlsafe_b64encode(
                hashlib.sha256(values["code_verifier"].encode()).digest()
            )
            .rstrip(b"=")
            .decode()
        )
        claims, expected_challenge = self.codes.pop(values["code"])
        assert challenge == expected_challenge
        assert values["grant_type"] == "authorization_code"
        token = self.token_override or jwt.encode(
            claims, self.key, algorithm="RS256", headers={"kid": "test-key"}
        )
        return httpx.Response(200, json={"id_token": token})


@pytest.fixture
def setup(tmp_path):
    engine = make_engine(f"sqlite:///{tmp_path / 'accounts.db'}")
    factory = sessionmaker(engine, expire_on_commit=False)
    settings = AuthSettings("test-client", "server-only-secret", cookie_secure=False)
    transport = GoogleTransport()
    identity = Identity(
        factory, settings, GoogleOAuth(settings, httpx.MockTransport(transport))
    )
    app = create_app(
        engine, factory, identity=identity, analyst=ResultAnalyst(FakeAnalystProvider())
    )
    with TestClient(app, follow_redirects=False) as client:
        yield client, factory, transport, identity, app
    engine.dispose()


def begin(client, google, subject="google-a", return_to="/me", mutation=None):
    response = client.get("/api/auth/google", params={"return_to": return_to})
    assert response.status_code == 303, response.text
    params = {
        k: v[0]
        for k, v in parse_qs(urlsplit(response.headers["location"]).query).items()
    }
    assert params["scope"] == "openid email profile"
    assert params["code_challenge_method"] == "S256"
    claims = {
        "sub": subject,
        "iss": "https://accounts.google.com",
        "aud": "test-client",
        "iat": int(time.time()),
        "exp": int(time.time()) + 3600,
        "nonce": params["nonce"],
        "name": "Google 小王",
        "email": "same@example.com",
        "email_verified": True,
        "picture": "https://lh3.googleusercontent.com/test-avatar",
    }
    if mutation:
        claims.update(mutation)
    code = secrets.token_urlsafe(20)
    google.codes[code] = claims, params["code_challenge"]
    return {"state": params["state"], "code": code}


def login(client, google, subject="google-a", return_to="/me"):
    response = client.get(
        "/api/auth/google/callback", params=begin(client, google, subject, return_to)
    )
    assert response.status_code == 303
    assert response.headers["location"] == return_to, response.headers["location"]
    user = client.get("/api/auth/me").json()["user"]
    assert user
    return user


@pytest.mark.parametrize(
    "path",
    ["/app", "/", "/price", "/blog", "/blog/turn-an-idea-into-a-game", "/me/trash", "/admin/blog", "/admin/analytics", "/admin/grants", "/terms", "/privacy", "/refund"],
)
def test_login_can_return_to_existing_product_from_landing(setup, path):
    client, _, google, _, _ = setup
    assert safe_return_path(path) == path
    login(client, google, return_to=path)


def anonymous_game(client, app):
    host = client.post(
        "/api/rooms", json={"title": "匿名保存局", "nickname": "房主"}
    ).json()
    rid = host["room"]["id"]
    guest = TestClient(app, follow_redirects=False)
    joined = guest.post(
        f"/api/rooms/{rid}/participants", json={"nickname": "好友"}
    ).json()
    start = client.post(f"/api/rooms/{rid}/start").json()
    for actor, participant in [(guest, joined), (client, host)]:
        for q in start["questions"]:
            response = actor.post(
                f"/api/rooms/{rid}/answers",
                json={
                    "question_id": q["id"],
                    "target_participant_id": participant["room"]["me"]["id"],
                },
            )
            assert response.status_code == 200, response.text
    for _ in range(100):
        if (
            client.get(f"/api/rooms/{rid}/result").json()["analysis"]["status"]
            == "completed"
        ):
            break
        time.sleep(0.01)
    return rid, host, guest, joined


def test_history_dates_include_utc_for_existing_sqlite_records(setup):
    client, factory, google, _, app = setup
    rid, host, guest, _ = anonymous_game(client, app)
    login(client, google)
    stored_time = datetime(2026, 10, 1, 2, 53, 35, tzinfo=timezone.utc).replace(
        tzinfo=None
    )  # SQLite stores UTC timestamps without their timezone.
    with transaction(factory) as db:
        room = db.get(Room, rid)
        db.get(Game, room.game_id).created_at = stored_time
        room.created_at = stored_time
        db.get(Participant, host["room"]["me"]["id"]).joined_at = stored_time
        db.get(Result, rid).created_at = stored_time
    history = client.get("/api/me/history").json()
    fields = [
        ("created", "created_at"),
        ("created", "latest_room_created_at"),
        ("played", "joined_at"),
        ("played", "room_created_at"),
        ("results", "joined_at"),
        ("results", "room_created_at"),
        ("results", "result_created_at"),
    ]
    for section, field in fields:
        value = datetime.fromisoformat(history[section][0][field])
        assert value == stored_time.replace(tzinfo=timezone.utc)
        assert value.utcoffset() == timedelta(0)
        assert value.astimezone(timezone(timedelta(hours=8))).hour == 10
    with factory() as db:
        assert db.get(Room, rid).created_at == stored_time
    guest.close()


def test_as_utc_preserves_instant_for_aware_datetimes():
    local_time = datetime(2026, 10, 1, 10, 53, tzinfo=timezone(timedelta(hours=8)))
    assert as_utc(local_time) == datetime(2026, 10, 1, 2, 53, tzinfo=timezone.utc)
    assert as_utc(local_time).tzinfo == timezone.utc


def test_anonymous_cookie_flow_claim_history_and_cross_device(setup):
    client, factory, google, identity, app = setup
    rid, host, guest, joined = anonymous_game(client, app)
    assert client.get("/api/auth/me").json()["user"] is None
    assert client.get("/api/me/history").status_code == 401
    user = login(client, google, return_to=f"/result/{rid}")
    history = client.get("/api/me/history").json()
    assert (
        len(history["created"])
        == len(history["played"])
        == len(history["results"])
        == 1
    )
    assert history["results"][0]["room_id"] == rid
    serialized = json.dumps(history)
    for forbidden in (
        "actual_option",
        "guessed_option",
        "target_participant_id",
        "fun_fact",
        "token_hash",
        "google_subject",
        "self_perception",
    ):
        assert forbidden not in serialized
    with factory() as db:
        p = db.get(Participant, host["room"]["me"]["id"])
        assert p.user_id == user["id"]
        assert db.get(Participant, joined["room"]["me"]["id"]).user_id is None
        room = db.get(Room, rid)
        assert (
            room.creator_user_id
            == db.get(Game, room.game_id).creator_user_id
            == user["id"]
        )
        assert db.get(GuestIdentity, p.guest_identity_id).claimed_user_id == user["id"]
    # New browser, no room bearer, same Google subject, same historical identity.
    device_b = TestClient(app, follow_redirects=False)
    assert login(device_b, google)["id"] == user["id"]
    assert device_b.get("/api/me/history").json()["results"] == history["results"]
    assert (
        device_b.get(f"/api/rooms/{rid}").json()["me"]["id"] == host["room"]["me"]["id"]
    )
    assert device_b.get(f"/api/rooms/{rid}/result").status_code == 200
    # Public sharing is anonymous and does not expose account or guest ownership.
    shared = TestClient(app).get(f"/api/rooms/{rid}/share")
    assert shared.status_code == 200
    for forbidden in (
        "user_id",
        "google_subject",
        "guest_identity",
        "choices",
        "voter_id",
    ):
        assert forbidden not in shared.text
    with transaction(factory) as db:
        saved_guest = db.scalar(
            select(GuestIdentity)
            .where(GuestIdentity.claimed_user_id == user["id"])
            .with_for_update()
        )
        identity.claim_guest_identity(db, saved_guest, db.get(User, user["id"]))
    assert client.get("/api/me/history").json() == history  # Claim is idempotent.
    guest.close()
    device_b.close()


def test_logout_revokes_session_and_guest_isolation(setup):
    client, factory, google, _, app = setup
    rid, host, guest, _ = anonymous_game(client, app)
    user = login(client, google)
    old_session = client.cookies.get("sg_session")
    old_guest = client.cookies.get("sg_guest")
    assert client.post("/api/auth/logout").status_code == 200
    assert client.get("/api/auth/me").json()["user"] is None
    assert client.cookies.get("sg_guest") != old_guest
    assert client.get(f"/api/rooms/{rid}/result").status_code == 401
    assert (
        client.get(
            f"/api/rooms/{rid}/result",
            headers={"Authorization": "Bearer " + host["session_token"]},
        ).status_code
        == 401
    )
    thief = TestClient(app)
    thief.cookies.set("sg_session", old_session)
    assert thief.get("/api/me/history").status_code == 401
    other = login(client, google, "google-b")
    assert other["id"] != user["id"]
    assert client.get("/api/me/history").json()["results"] == []
    assert client.get(f"/api/rooms/{rid}/result").status_code == 401
    assert client.get(f"/api/rooms/{rid}").json().get("me") is None
    with factory() as db:
        assert db.scalar(
            select(AuthSession).where(AuthSession.token_hash == token_hash(old_session))
        ).revoked_at
    guest.close()
    thief.close()


def test_guest_cannot_be_claimed_by_second_account(setup):
    client, factory, google, identity, _ = setup
    client.post("/api/rooms", json={"title": "旧访客", "nickname": "访客"})
    user = login(client, google)
    with transaction(factory) as db:
        guest = db.scalar(
            select(GuestIdentity)
            .where(GuestIdentity.claimed_user_id == user["id"])
            .with_for_update()
        )
        second = User(google_subject="second", nickname="第二人")
        db.add(second)
        db.flush()
        with pytest.raises(Exception) as error:
            identity.claim_guest_identity(db, guest, second)
        assert error.value.status_code == 409
        assert guest.claimed_user_id == user["id"]


def test_arbitrary_guest_and_user_input_does_not_claim_data(setup):
    client, factory, google, _, app = setup
    host = client.post(
        "/api/rooms", json={"title": "自己的局", "nickname": "同名"}
    ).json()
    stranger = TestClient(app, follow_redirects=False)
    stranger.cookies.set("sg_guest", "invented-other-guest-token")
    login(stranger, google, "stranger")
    assert stranger.get("/api/me/history").json()["created"] == []
    assert (
        stranger.post(
            "/api/rooms", json={"title": "冒名", "nickname": "同名", "user_id": "other"}
        ).status_code
        == 422
    )
    assert (
        stranger.post(
            "/api/auth/import-guest",
            json={"credentials": [{"room_id": host["room"]["id"], "token": "x" * 32}]},
        ).json()["imported"]
        == []
    )
    with factory() as db:
        assert db.get(Participant, host["room"]["me"]["id"]).user_id is None
    stranger.close()


def test_legacy_bearer_import_only_verifies_unowned_credential(setup):
    client, factory, google, _, app = setup
    host = client.post(
        "/api/rooms", json={"title": "旧版本游戏", "nickname": "旧昵称"}
    ).json()
    rid, pid = host["room"]["id"], host["room"]["me"]["id"]
    with factory.begin() as db:
        p, room = db.get(Participant, pid), db.get(Room, rid)
        p.guest_identity_id = None
        room.creator_guest_id = None
        db.get(Game, room.game_id).creator_guest_id = None
    client.cookies.clear()
    payload = {"credentials": [{"room_id": rid, "token": host["session_token"]}]}
    assert client.post("/api/auth/import-guest", json=payload).json()["imported"] == [
        rid
    ]
    assert client.get(f"/api/rooms/{rid}").json()["me"]["id"] == pid
    stranger = TestClient(app, follow_redirects=False)
    assert (
        stranger.post("/api/auth/import-guest", json=payload).json()["imported"] == []
    )
    login(client, google)
    assert len(client.get("/api/me/history").json()["created"]) == 1
    stranger.close()


@pytest.mark.parametrize(
    "mutation",
    [
        {"aud": "wrong-client"},
        {"iss": "https://attacker.test"},
        {"nonce": "wrong-nonce"},
        {"exp": 1},
        {"iat": int(time.time()) + 3600},
        {"azp": "other-client"},
        {"sub": ""},
    ],
)
def test_oidc_rejects_wrong_claims(setup, mutation):
    client, factory, google, _, _ = setup
    flow = begin(client, google, mutation=mutation)
    response = client.get("/api/auth/google/callback", params=flow)
    assert "error=login_failed" in response.headers["location"]
    assert client.get("/api/auth/me").json()["user"] is None
    with factory() as db:
        assert db.scalar(select(func.count()).select_from(User)) == 0


def test_unsigned_token_is_not_accepted(setup):
    client, _, google, _, _ = setup
    flow = begin(client, google)
    google.token_override = jwt.encode({"sub": "invented"}, "", algorithm="none")
    response = client.get("/api/auth/google/callback", params=flow)
    assert "error=login_failed" in response.headers["location"]
    assert client.get("/api/auth/me").json()["user"] is None


def test_oauth_state_browser_binding_expiry_and_replay(setup):
    client, factory, google, _, app = setup
    flow = begin(client, google)
    stranger = TestClient(app, follow_redirects=False)
    assert (
        "error=login_failed"
        in stranger.get("/api/auth/google/callback", params=flow).headers["location"]
    )
    assert len(google.calls) == 0
    callback = client.get("/api/auth/google/callback", params=flow)
    assert callback.headers["location"] == "/me"
    assert len(google.calls) == 1
    assert (
        "error=login_failed"
        in client.get("/api/auth/google/callback", params=flow).headers["location"]
    )
    assert len(google.calls) == 1
    client.post("/api/auth/logout")
    expired = begin(client, google)
    with factory.begin() as db:
        db.get(OAuthAttempt, token_hash(expired["state"])).expires_at = 1
    assert (
        "error=login_failed"
        in client.get("/api/auth/google/callback", params=expired).headers["location"]
    )
    assert client.get("/api/auth/me").json()["user"] is None
    stranger.close()


def test_account_key_is_google_subject_not_shared_email(setup):
    client, _, google, _, app = setup
    a = login(client, google, "subject-a")
    b_client = TestClient(app, follow_redirects=False)
    b = login(b_client, google, "subject-b")
    assert a["email"] == b["email"] and a["id"] != b["id"]
    b_client.close()


def test_csrf_limit_secure_cookie_and_session_expiry(setup):
    client, factory, google, _identity, _ = setup
    login(client, google)
    assert (
        client.post(
            "/api/auth/logout", headers={"Origin": "https://attacker.test"}
        ).status_code
        == 403
    )
    assert (
        client.post(
            "/api/auth/logout", headers={"Sec-Fetch-Site": "cross-site"}
        ).status_code
        == 403
    )
    assert client.get("/api/auth/me").json()["user"]
    with factory.begin() as db:
        db.scalar(select(AuthSession)).expires_at = 1
    assert client.get("/api/me/history").status_code == 401
    from fastapi import Response

    response = Response()
    production = Identity(
        factory,
        AuthSettings(
            "id", "secret", "https://game.test/api/auth/google/callback", True
        ),
    )
    production.cookie(response, "sg_session", "test", 100)
    assert (
        "Secure" in response.headers["set-cookie"]
        and "HttpOnly" in response.headers["set-cookie"]
        and "SameSite=lax" in response.headers["set-cookie"]
    )
    for _ in range(14):
        assert client.get("/api/auth/google").status_code == 303
    assert client.get("/api/auth/google").status_code == 429


@pytest.mark.parametrize(
    "path",
    [
        "https://evil.test",
        "//evil.test",
        "/\\evil",
        "/api/auth/google",
        "javascript:alert(1)",
        "/\r\nevil",
    ],
)
def test_login_cannot_redirect_outside_product(path):
    assert safe_return_path(path) == "/me"


def test_history_replay_is_owned_idempotent_and_uses_saved_questions(setup):
    client, factory, google, _, app = setup
    rid, _, guest, _ = anonymous_game(client, app)
    login(client, google)
    game_id = client.get("/api/me/history").json()["created"][0]["game_id"]
    payload = {"request_token": secrets.token_urlsafe(32)}
    response = client.post(f"/api/me/games/{game_id}/replay", json=payload)
    assert response.status_code == 201
    replay_id = response.json()["room"]["id"]
    assert replay_id != rid
    assert (
        client.post(f"/api/me/games/{game_id}/replay", json=payload).json()["room"][
            "id"
        ]
        == replay_id
    )
    stranger = TestClient(app, follow_redirects=False)
    login(stranger, google, "other")
    assert (
        stranger.post(f"/api/me/games/{game_id}/replay", json=payload).status_code
        == 404
    )
    assert stranger.get(f"/api/rooms/{rid}/result").status_code == 401
    with factory() as db:
        source = service_questions(db, game_id)
        replay_game_id = db.get(Room, replay_id).game_id
        assert source == service_questions(db, replay_game_id)
    guest.close()
    stranger.close()


def service_questions(db, game_id):
    from app.models import Question

    return [
        (q.content, q.order, q.type, q.options, q.config)
        for q in db.scalars(
            select(Question).where(Question.game_id == game_id).order_by(Question.order)
        )
    ]


def test_migration_remains_idempotent_with_claimed_data(setup):
    client, factory, google, _, _ = setup
    host = client.post(
        "/api/rooms", json={"title": "迁移保留", "nickname": "我"}
    ).json()
    user = login(client, google)
    migrate(factory.kw["bind"])
    migrate(factory.kw["bind"])
    with factory() as db:
        assert db.get(Participant, host["room"]["me"]["id"]).user_id == user["id"]
        assert db.execute(text("PRAGMA foreign_key_check")).fetchall() == []


def test_concurrent_google_callbacks_only_one_account_can_claim_guest(setup):
    client, factory, google, _, app = setup
    created = client.post(
        "/api/rooms", json={"title": "并发领取", "nickname": "我"}
    ).json()
    raw_guest = client.cookies.get("sg_guest")
    devices = [TestClient(app, follow_redirects=False) for _ in range(2)]
    flows = []
    for i, device in enumerate(devices):
        device.cookies.set("sg_guest", raw_guest)
        flows.append(begin(device, google, "concurrent-" + str(i)))
    with ThreadPoolExecutor(max_workers=2) as pool:
        responses = list(
            pool.map(
                lambda item: item[0].get("/api/auth/google/callback", params=item[1]),
                zip(devices, flows),
            )
        )
    locations = [r.headers["location"] for r in responses]
    assert locations.count("/me") == 1
    assert sum("error=claim_conflict" in location for location in locations) == 1
    with factory() as db:
        assert db.scalar(select(func.count()).select_from(User)) == 1
        assert db.scalar(select(func.count()).select_from(AuthSession)) == 1
        assert db.get(Participant, created["room"]["me"]["id"]).user_id
    for device in devices:
        device.close()


@pytest.mark.parametrize("mode", ["knows_me", "role_test"])
def test_account_history_preserves_mode_privacy_and_saved_game_replay(setup, mode):
    from app.ai.schemas import parse_game
    from test_multi_modes import ModeAnalystProvider, knows_game, role_game

    client, factory, google, _, app = setup
    app.state.analysis_jobs.analyst.provider = ModeAnalystProvider()
    content = parse_game(knows_game() if mode == "knows_me" else role_game())
    draft = app.state.designer.drafts.issue(
        content, "test mode", "test-model", "test", []
    )
    creation_token = secrets.token_urlsafe(32)
    saved = client.post(
        "/api/games",
        json={
            "draft_id": draft.draft_id,
            "draft_token": draft.draft_token,
            "creation_token": creation_token,
        },
    )
    assert saved.status_code == 201
    created = client.post(
        "/api/rooms",
        json={
            "game_id": saved.json()["id"],
            "game_token": creation_token,
            "nickname": "自己",
        },
    ).json()
    rid = created["room"]["id"]
    guest = TestClient(app)
    guest.post(f"/api/rooms/{rid}/participants", json={"nickname": "朋友"}).json()
    questions = client.post(f"/api/rooms/{rid}/start").json()["questions"]
    types = ["self_choice", "guess_choice"] if mode == "knows_me" else ["single_choice"]
    for answer_type in types:
        for i, actor in [(1, guest), (0, client)]:
            for q in questions:
                body = {
                    "question_id": q["id"],
                    "selected_option_id": q["options"][
                        i if answer_type == "self_choice" else 0
                    ]["id"],
                    "answer_type": answer_type if mode == "knows_me" else q["type"],
                }
                response = actor.post(f"/api/rooms/{rid}/answers", json=body)
                assert response.status_code == 200, response.text
    for _ in range(100):
        if (
            client.get(f"/api/rooms/{rid}/result").json()["analysis"]["status"]
            == "completed"
        ):
            break
        time.sleep(0.01)
    user = login(client, google)
    history = client.get("/api/me/history").json()
    assert history["results"][0]["game_mode"] == mode
    assert history["results"][0]["role"]
    for key in (
        "actual_option",
        "guessed_option",
        "selected_option",
        "comparisons",
        "value_json",
        "raw_dimensions",
    ):
        assert key not in json.dumps(history)
    if mode == "knows_me":
        assert history["results"][0]["score"]["correct"] == 0
    device = TestClient(app, follow_redirects=False)
    assert login(device, google)["id"] == user["id"]
    assert device.get(f"/api/rooms/{rid}/result").status_code == 200
    played_again = device.post(
        f"/api/me/games/{saved.json()['id']}/replay",
        json={"request_token": secrets.token_urlsafe(32)},
    )
    assert played_again.status_code == 201
    with factory() as db:
        replay_game_id = db.get(Room, played_again.json()["room"]["id"]).game_id
        assert service_questions(db, saved.json()["id"]) == service_questions(
            db, replay_game_id
        )
    guest.close()
    device.close()


def test_history_card_metadata_and_per_tab_pagination(setup):
    client, factory, google, _, _ = setup
    user = login(client, google)
    # Pagination requires more than the three trial rooms.
    from app.billing import wallet

    with transaction(factory) as db:
        wallet(db, user=db.get(User, user["id"])).paid_balance = 30
    rooms = []
    for index in range(21):
        response = client.post(
            "/api/rooms", json={"title": f"同一套题 {index}", "nickname": "自己"}
        )
        assert response.status_code == 201
        rooms.append(response.json()["room"])
    history = client.get("/api/me/history").json()
    assert len(history["created"]) == len(history["played"]) == 12
    assert history["counts"] == {"created": 21, "joined": 21, "results": 0}
    assert history["created_total"] == 21
    assert history["has_more_by_tab"] == {
        "created": True,
        "joined": True,
        "results": False,
    }
    game = history["created"][0]
    assert game["question_count"] == 8
    assert game["latest_room_status"] == "WAITING"
    assert game["participant_count"] == 1
    assert game["result_available"] is False
    assert game["latest_room_created_at"]
    assert history["played"][0]["room_created_at"]
    assert history["played"][0]["participant_count"] == 1
    second = client.get("/api/me/history?page=2").json()
    assert len(second["created"]) == len(second["played"]) == 9
    for section, identity in (("created", "game_id"), ("played", "participant_id")):
        first_ids = {record[identity] for record in history[section]}
        second_ids = {record[identity] for record in second[section]}
        assert first_ids.isdisjoint(second_ids)
        assert len(first_ids | second_ids) == 21
    assert second["counts"] == history["counts"]
    assert not any(second["has_more_by_tab"].values())
    assert (
        client.post(f"/api/me/history/created/{game['game_id']}/hide").status_code
        == 200
    )
    updated = client.get("/api/me/history").json()
    assert len(updated["created"]) == 12
    assert updated["counts"] == {"created": 20, "joined": 21, "results": 0}
    assert updated["created_total"] == 21
    assert updated["has_more_by_tab"] == {
        "created": True,
        "joined": True,
        "results": False,
    }
    assert game["game_id"] not in [g["game_id"] for g in updated["created"]]
    assert client.get(f"/api/rooms/{rooms[-1]['id']}").json()["status"] == "WAITING"


def test_history_removal_is_owned_idempotent_and_does_not_delete_game_data(setup):
    from app.models import Answer, HiddenHistoryRecord, Question, Result

    client, factory, google, _, app = setup
    rid, host, guest, _ = anonymous_game(client, app)
    login(client, google)
    history = client.get("/api/me/history").json()
    pid = host["room"]["me"]["id"]
    game_id = history["created"][0]["game_id"]
    assert history["results"][0]["result_created_at"]
    assert history["counts"] == {"created": 1, "joined": 1, "results": 1}
    tables = [Game, Room, Participant, Question, Answer, Result]
    with factory() as db:
        before = [db.scalar(select(func.count()).select_from(t)) for t in tables]
    stranger = TestClient(app, follow_redirects=False)
    assert stranger.post(f"/api/me/history/results/{pid}/hide").status_code == 401
    login(stranger, google, "stranger")
    for section, record_id in [("created", game_id), ("joined", pid), ("results", pid)]:
        assert (
            stranger.post(f"/api/me/history/{section}/{record_id}/hide").status_code
            == 404
        )
    assert client.post(f"/api/me/history/unknown/{pid}/hide").status_code == 404
    for _ in range(2):
        assert client.post(f"/api/me/history/results/{pid}/hide").json() == {
            "hidden": True
        }
    updated = client.get("/api/me/history").json()
    assert updated["results"] == []
    assert updated["counts"] == {"created": 1, "joined": 1, "results": 0}
    assert updated["created_total"] == 1
    assert len(updated["created"]) == len(updated["played"]) == 1
    assert client.get(f"/api/rooms/{rid}/result").status_code == 200
    assert guest.get(f"/api/rooms/{rid}/share").status_code == 200
    with factory() as db:
        assert [
            db.scalar(select(func.count()).select_from(t)) for t in tables
        ] == before
        assert db.scalar(select(func.count()).select_from(HiddenHistoryRecord)) == 1
    migrate(factory.kw["bind"])
    migrate(factory.kw["bind"])
    device = TestClient(app, follow_redirects=False)
    login(device, google)
    assert device.get("/api/me/history").json()["results"] == []
    assert device.get(f"/api/rooms/{rid}/result").status_code == 200
    assert client.post(f"/api/me/history/created/{game_id}/hide").status_code == 200
    assert client.get("/api/me/history").json()["created"] == []
    # Hidden creation history does not revoke ownership or saved-question replay.
    assert (
        client.post(
            f"/api/me/games/{game_id}/replay",
            json={"request_token": secrets.token_urlsafe(32)},
        ).status_code
        == 201
    )
    guest.close()
    stranger.close()
    device.close()
