import time
from dataclasses import replace

import httpx
import pytest
from app.email_auth import MailSettings
from app.migrations import migrate
from app.models import EmailChallenge, EmailIdentity, GuestIdentity, User
from app.service import transaction
from fastapi.testclient import TestClient
from sqlalchemy import inspect, select, text
from test_auth import (
    anonymous_game,
    begin,
    login,
    setup,  # noqa: F401
)


@pytest.fixture
def mailbox(setup):  # noqa: F811
    original, factory, google, identity, app = setup
    sent = []
    identity.email.settings = MailSettings(
        mode="smtp", secret="s" * 48, host="smtp.test", sender="games@test.example"
    )
    identity.email.deliver = lambda email, code, challenge: sent.append(
        (email, code, challenge)
    )
    client = TestClient(
        app,
        base_url="http://localhost:8000",
        client=("127.0.0.1", 50000),
        follow_redirects=False,
    )
    yield client, sent, original, factory, google, identity, app
    client.close()


def request_code(client, sent, email="friend@example.com", return_to="/me"):
    response = client.post(
        "/api/auth/request-code", json={"email": email, "return_to": return_to}
    )
    assert response.status_code == 200, response.text
    assert sent[-1][2] == response.json()["challenge_id"]
    assert sent[-1][1] not in response.text
    return {"challenge_id": sent[-1][2], "code": sent[-1][1]}


def test_register_claim_history_return_context_cross_device_and_logout(mailbox):
    client, sent, original, factory, _, _, app = mailbox
    original.base_url = httpx.URL("http://localhost:8000")
    rid, _host, guest, _ = anonymous_game(original, app)
    client.cookies.update(original.cookies)
    data = request_code(client, sent, "Friend@Example.COM", f"/result/{rid}")
    response = client.post("/api/auth/verify-code", json=data)
    assert response.status_code == 200, response.text
    user = response.json()["user"]
    assert user["email"] == "friend@example.com"
    assert response.json()["return_to"] == f"/result/{rid}"
    assert "HttpOnly" in response.headers["set-cookie"]
    assert len(client.get("/api/me/history").json()["results"]) == 1
    assert client.get(f"/api/rooms/{rid}/result").json()["saved_to_account"] is True
    assert client.post("/api/auth/verify-code", json=data).status_code == 400
    assert client.post("/api/auth/logout").status_code == 200
    assert client.get("/api/me/history").status_code == 401
    with transaction(factory) as db:
        db.get(EmailChallenge, data["challenge_id"]).expires_at = int(time.time()) - 1
        assert db.get(User, user["id"]).google_subject is None
    device = TestClient(
        app, base_url="http://localhost:8000", client=("127.0.0.1", 50001)
    )
    again = request_code(device, sent)
    assert (
        device.post("/api/auth/verify-code", json=again).json()["user"]["id"]
        == user["id"]
    )
    assert len(device.get("/api/me/history").json()["results"]) == 1
    guest.close()
    device.close()


def test_wrong_code_attempts_commit_expiry_and_browser_binding(mailbox):
    client, sent, _, factory, _, _, app = mailbox
    data = request_code(client, sent)
    other = TestClient(
        app, base_url="http://localhost:8000", client=("127.0.0.1", 50001)
    )
    assert other.post("/api/auth/verify-code", json=data).status_code == 400
    with factory() as db:
        assert db.get(EmailChallenge, data["challenge_id"]).attempts == 0
    wrong = {**data, "code": "000000" if data["code"] != "000000" else "111111"}
    for _ in range(5):
        assert client.post("/api/auth/verify-code", json=wrong).status_code == 400
    assert client.post("/api/auth/verify-code", json=data).status_code == 400
    with factory() as db:
        challenge = db.get(EmailChallenge, data["challenge_id"])
        assert challenge.attempts == 5 and challenge.consumed_at
        assert challenge.code_hash != data["code"]
    fresh = request_code(client, sent, "another@example.com")
    with transaction(factory) as db:
        db.get(EmailChallenge, fresh["challenge_id"]).expires_at = int(time.time()) - 1
    assert client.post("/api/auth/verify-code", json=fresh).status_code == 400
    other.close()


def test_cooldown_resend_invalidates_previous_code_and_limits(mailbox):
    client, sent, _, factory, _, _, _ = mailbox
    old = request_code(client, sent)
    assert (
        client.post(
            "/api/auth/request-code", json={"email": "friend@example.com"}
        ).status_code
        == 429
    )
    with transaction(factory) as db:
        db.get(EmailChallenge, old["challenge_id"]).expires_at -= 61
    fresh = request_code(client, sent)
    assert client.post("/api/auth/verify-code", json=old).status_code == 400
    assert client.post("/api/auth/verify-code", json=fresh).status_code == 200
    for _ in range(15):
        client.post("/api/auth/request-code", json={"email": "friend@example.com"})
    assert (
        client.post(
            "/api/auth/request-code", json={"email": "friend@example.com"}
        ).status_code
        == 429
    )


def test_google_then_email_and_email_then_google_share_verified_account(mailbox):
    client, sent, _, factory, google, _, _ = mailbox
    user = login(client, google)
    email = user["email"]
    client.post("/api/auth/logout")
    data = request_code(client, sent, email)
    assert (
        client.post("/api/auth/verify-code", json=data).json()["user"]["id"]
        == user["id"]
    )
    client.post("/api/auth/logout")
    data = request_code(client, sent, "first@example.com")
    email_user = client.post("/api/auth/verify-code", json=data).json()["user"]
    client.post("/api/auth/logout")
    callback = begin(
        client,
        google,
        "new-google-sub",
        mutation={
            "email": "first@example.com",
            "email_verified": True,
            "hd": "example.com",
        },
    )
    assert client.get("/api/auth/google/callback", params=callback).status_code == 303
    assert client.get("/api/auth/me").json()["user"]["id"] == email_user["id"]
    with factory() as db:
        assert db.get(User, email_user["id"]).google_subject == "new-google-sub"


def test_unverified_google_email_does_not_link_and_claim_conflicts_rollback(mailbox):
    client, sent, _, factory, google, _, _app = mailbox
    data = request_code(client, sent)
    email_user = client.post("/api/auth/verify-code", json=data).json()["user"]
    old_guest = client.cookies.get("sg_guest")
    client.post("/api/auth/logout")
    callback = begin(
        client,
        google,
        "unverified",
        mutation={"email": "friend@example.com", "email_verified": False},
    )
    client.get("/api/auth/google/callback", params=callback)
    assert client.get("/api/auth/me").json()["user"]["id"] != email_user["id"]
    client.post("/api/auth/logout")
    with transaction(factory) as db:
        db.get(EmailChallenge, data["challenge_id"]).expires_at -= 601
    conflict = request_code(client, sent, "other@example.com")
    with transaction(factory) as db:
        challenge = db.get(EmailChallenge, conflict["challenge_id"])
        db.get(GuestIdentity, challenge.guest_identity_id).claimed_user_id = email_user[
            "id"
        ]
    assert client.post("/api/auth/verify-code", json=conflict).status_code == 409
    with factory() as db:
        assert db.get(EmailIdentity, "other@example.com") is None
    assert old_guest


@pytest.mark.parametrize(
    "email", ["not-an-email", "a\r\nb@example.com", ".x@example.com", "a@bad..com"]
)
def test_invalid_addresses_rejected(mailbox, email):
    client, sent, *_ = mailbox
    assert (
        client.post("/api/auth/request-code", json={"email": email}).status_code == 422
    )
    assert sent == []


def test_delivery_failure_invalidates_code_and_does_not_leak(mailbox):
    client, _sent, _, factory, _, identity, _ = mailbox

    def fail(*args):
        raise OSError("smtp-secret-password")

    identity.email.deliver = fail
    response = client.post(
        "/api/auth/request-code", json={"email": "friend@example.com"}
    )
    assert response.status_code == 502
    assert "smtp-secret-password" not in response.text
    with factory() as db:
        assert db.scalar(select(EmailChallenge)).consumed_at


def test_preview_local_only_no_public_code_and_safe_return(mailbox, tmp_path):
    client, _, _, _, _, identity, app = mailbox
    identity.email.settings = replace(
        identity.email.settings, mode="preview", preview_dir=tmp_path
    )
    identity.email.deliver = identity.email.send
    response = client.post(
        "/api/auth/request-code",
        json={"email": "friend@example.com", "return_to": "https://evil.example"},
    )
    assert response.status_code == 200
    preview = next(tmp_path.glob("*.eml")).read_text(encoding="utf-8")
    assert "friend@example.com" in preview
    assert "code" not in response.json()
    remote = TestClient(app, base_url="http://localhost:8000", client=("192.0.2.1", 80))
    assert remote.get("/api/auth/me").json()["email_enabled"] is False
    assert (
        remote.post(
            "/api/auth/request-code", json={"email": "x@example.com"}
        ).status_code
        == 503
    )
    remote.close()


def test_nullable_google_migration_keeps_existing_account_references(mailbox):
    client, sent, _, factory, _, _, _ = mailbox
    data = request_code(client, sent)
    user = client.post("/api/auth/verify-code", json=data).json()["user"]
    engine = factory.kw["bind"]
    migrate(engine)
    migrate(engine)
    with factory() as db:
        assert db.get(User, user["id"]).google_subject is None
        assert db.get(EmailIdentity, user["email"]).user_id == user["id"]
        assert db.execute(text("pragma foreign_key_check")).fetchall() == []
    assert next(
        c for c in inspect(engine).get_columns("users") if c["name"] == "google_subject"
    )["nullable"]


def test_upgrade_legacy_google_user_table_retains_foreign_keys(tmp_path):
    from app.database import Base, make_engine
    from app.models import AuthSession, Game
    from sqlalchemy.orm import sessionmaker
    from sqlalchemy.schema import CreateTable

    engine = make_engine(f"sqlite:///{tmp_path / 'legacy.db'}")
    ddl = str(CreateTable(User.__table__).compile(dialect=engine.dialect)).replace(
        "google_subject VARCHAR(255)", "google_subject VARCHAR(255) NOT NULL"
    )
    with engine.begin() as connection:
        connection.exec_driver_sql(ddl)
    Base.metadata.create_all(engine)
    factory = sessionmaker(engine)
    with transaction(factory) as db:
        user = User(
            google_subject="legacy-sub", email="old@example.com", nickname="Original"
        )
        db.add(user)
        db.flush()
        user_id = user.id
        db.add_all(
            [
                GuestIdentity(token_hash="a" * 64, claimed_user_id=user_id),
                AuthSession(
                    user_id=user_id,
                    token_hash="b" * 64,
                    expires_at=int(time.time()) + 600,
                ),
                Game(title="Old game", creator_user_id=user_id),
            ]
        )
    migrate(engine)
    migrate(engine)
    with factory() as db:
        assert db.get(User, user_id).google_subject == "legacy-sub"
        assert db.scalar(select(Game)).creator_user_id == user_id
        assert db.scalar(select(AuthSession)).user_id == user_id
        assert db.scalar(select(GuestIdentity)).claimed_user_id == user_id
        assert db.execute(text("pragma foreign_key_check")).fetchall() == []
        db.add(User(email="new@example.com", nickname="Email"))
        db.commit()
    engine.dispose()


def test_google_third_party_email_requires_current_email_proof(mailbox):
    client, sent, _, factory, google, _, _ = mailbox
    data = request_code(client, sent)
    user = client.post("/api/auth/verify-code", json=data).json()["user"]
    client.post("/api/auth/logout")
    callback = begin(
        client,
        google,
        "old-third-party",
        mutation={"email": "friend@example.com", "email_verified": True},
    )
    response = client.get("/api/auth/google/callback", params=callback)
    assert "email_verification_required" in response.headers["location"]
    assert client.get("/api/auth/me").json()["user"] is None
    with factory() as db:
        assert db.get(User, user["id"]).google_subject is None


def test_concurrent_code_consumption_creates_one_session(mailbox):
    from concurrent.futures import ThreadPoolExecutor

    from app.models import AuthSession

    client, sent, _, factory, _, _, app = mailbox
    data = request_code(client, sent)
    peers = [
        TestClient(app, base_url="http://localhost:8000", client=("127.0.0.1", port))
        for port in (50100, 50101)
    ]
    for peer in peers:
        peer.cookies.update(client.cookies)
    try:
        with ThreadPoolExecutor(max_workers=2) as pool:
            codes = list(
                pool.map(
                    lambda peer: (
                        peer.post("/api/auth/verify-code", json=data).status_code
                    ),
                    peers,
                )
            )
        assert sorted(codes) == [200, 400]
        with factory() as db:
            assert len(list(db.scalars(select(AuthSession)))) == 1
    finally:
        for peer in peers:
            peer.close()


def test_resend_request_uses_server_key_sender_text_and_idempotency(mailbox):
    client, _, _, factory, _, identity, _ = mailbox
    captured = []
    identity.email.settings = replace(
        identity.email.settings,
        mode="resend",
        resend_api_key="re_server_only",
        resend_sender="Friends <noreply@example.com>",
    )

    def deliver(request):
        import json

        assert str(request.url) == "https://api.resend.com/emails"
        assert request.headers["authorization"] == "Bearer re_server_only"
        payload = json.loads(request.content)
        captured.append((payload, request.headers["idempotency-key"]))
        return httpx.Response(200, json={"id": "resend-email-id"})

    identity.email.resend_transport = httpx.MockTransport(deliver)
    identity.email.deliver = identity.email.send
    assert client.get("/api/auth/me").json()["email_enabled"] is True
    response = client.post(
        "/api/auth/request-code", json={"email": "friend@example.com"}
    )
    assert response.status_code == 200, response.text
    challenge_id = response.json()["challenge_id"]
    payload, idem = captured[0]
    assert payload["from"] == "Friends <noreply@example.com>"
    assert payload["to"] == ["friend@example.com"]
    assert idem == "email-code/" + challenge_id
    assert "10 分钟" in payload["text"]
    import re

    code = re.search(r"验证码是：(\d{6})", payload["text"]).group(1)
    assert "re_server_only" not in response.text and "code" not in response.json()
    with factory() as db:
        assert db.get(EmailChallenge, challenge_id).code_hash == identity.email.digest(
            challenge_id, code
        )
    assert (
        client.post(
            "/api/auth/verify-code", json={"challenge_id": challenge_id, "code": code}
        ).status_code
        == 200
    )


@pytest.mark.parametrize(
    "case", [401, 403, 429, 500, "timeout", "invalid_json", "missing_id"]
)
def test_resend_failure_invalidates_code_without_leaking_or_falling_back(
    mailbox, tmp_path, case
):
    client, _, _, factory, _, identity, _ = mailbox
    identity.email.settings = replace(
        identity.email.settings,
        mode="resend",
        resend_api_key="re_server_only",
        resend_sender="noreply@example.com",
        preview_dir=tmp_path,
    )

    def fail(request):
        if case == "timeout":
            raise httpx.ReadTimeout("re_server_only", request=request)
        if case == "invalid_json":
            return httpx.Response(200, text="re_server_only")
        if case == "missing_id":
            return httpx.Response(200, json={})
        return httpx.Response(
            case, json={"message": "re_server_only sensitive provider response"}
        )

    identity.email.resend_transport = httpx.MockTransport(fail)
    identity.email.deliver = identity.email.send
    response = client.post(
        "/api/auth/request-code", json={"email": "friend@example.com"}
    )
    assert response.status_code == 502
    assert "re_server_only" not in response.text
    assert not list(tmp_path.glob("*.eml"))
    with factory() as db:
        assert db.scalar(select(EmailChallenge)).consumed_at


def test_resend_requires_both_configuration_values_and_secure_production(mailbox):
    client, _, _, _, _, identity, app = mailbox
    for key, sender in [
        ("", "noreply@example.com"),
        ("re_server_only", ""),
        ("re_server_only", "x\r\nInjected: header"),
    ]:
        identity.email.settings = replace(
            identity.email.settings,
            mode="resend",
            resend_api_key=key,
            resend_sender=sender,
        )
        assert client.get("/api/auth/me").json()["email_enabled"] is False
        assert (
            client.post(
                "/api/auth/request-code", json={"email": "friend@example.com"}
            ).status_code
            == 503
        )
    identity.email.settings = replace(
        identity.email.settings,
        resend_api_key="re_server_only",
        resend_sender="noreply@example.com",
    )
    external = TestClient(app, base_url="http://game.example", client=("192.0.2.1", 80))
    assert external.get("/api/auth/me").json()["email_enabled"] is False
    external.close()
    identity.settings = replace(identity.settings, cookie_secure=True)
    external = TestClient(
        app, base_url="https://game.example", client=("192.0.2.1", 80)
    )
    assert external.get("/api/auth/me").json()["email_enabled"] is True
    external.close()
