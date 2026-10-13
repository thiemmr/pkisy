# Imported pytest fixtures intentionally share their names with test parameters.
# ruff: noqa: F811
import pytest
from dataclasses import replace
from app.migrations import migrate
from app.models import AuthSession, EmailChallenge, EmailIdentity, User
from app.passwords import hash_password
from app.service import transaction
from fastapi.testclient import TestClient
from sqlalchemy import inspect, select, text
from test_auth import anonymous_game, setup  # noqa: F401
from test_email_auth import mailbox, request_code  # noqa: F401

PASSWORD = "Friends party 2026!"


def test_email_registration_defaults_closed_and_can_be_reopened(monkeypatch):
    from app.email_auth import MailSettings

    monkeypatch.delenv("AUTH_EMAIL_REGISTRATION_ENABLED", raising=False)
    assert MailSettings.from_env().registration_enabled is False
    monkeypatch.setenv("AUTH_EMAIL_REGISTRATION_ENABLED", "true")
    assert MailSettings.from_env().registration_enabled is True


@pytest.mark.parametrize("intent", ["register", "continue"])
def test_closed_email_registration_blocks_new_signup_and_legacy_requests(mailbox, intent):
    client, sent, _, factory, _, identity, _ = mailbox
    identity.email.settings = replace(identity.email.settings, registration_enabled=False)
    response = client.post("/api/auth/request-code", json={
        "email": "new@example.com", "intent": intent,
        **({"password": PASSWORD} if intent == "register" else {}),
    })
    assert response.status_code == 403
    assert not sent
    with factory() as db:
        assert not list(db.scalars(select(User)))
        assert not list(db.scalars(select(EmailChallenge)))
    state = client.get("/api/auth/me").json()
    assert state["email_registration_enabled"] is False
    assert state["password_enabled"] is True
    assert state["email_enabled"] is True


@pytest.mark.parametrize("intent", ["register", "continue"])
def test_closed_registration_rejects_previously_issued_signup_codes(mailbox, intent):
    client, sent, _, factory, _, identity, _ = mailbox
    proof = password_code(client, sent) if intent == "register" else request_code(client, sent)
    identity.email.settings = replace(identity.email.settings, registration_enabled=False)
    response = client.post("/api/auth/verify-code", json={
        **proof, **({"password": PASSWORD} if intent == "register" else {}),
    })
    assert response.status_code == 403
    with factory() as db:
        assert not list(db.scalars(select(User)))
        assert not list(db.scalars(select(EmailIdentity)))


def test_closing_signup_preserves_existing_password_login_and_reset(mailbox):
    client, sent, _, _, _, identity, _ = mailbox
    original, _ = set_password(client, sent)
    client.post("/api/auth/logout")
    identity.email.settings = replace(identity.email.settings, registration_enabled=False)
    assert client.post("/api/auth/login", json={"email": "friend@example.com", "password": PASSWORD}).status_code == 200
    with transaction(identity.factory) as db:
        for challenge in db.scalars(select(EmailChallenge)):
            challenge.expires_at -= 61
    changed, _ = set_password(client, sent, password="New password 2026!", intent="reset_password")
    assert changed["user"]["id"] == original["user"]["id"]


def password_code(
    client, sent, email="friend@example.com", return_to="/me", intent="register"
):
    response = client.post(
        "/api/auth/request-code",
        json={
            "email": email,
            "return_to": return_to,
            "intent": intent,
            **({"password": PASSWORD} if intent == "register" else {}),
        },
    )
    assert response.status_code == 200
    assert sent[-1][2] == response.json()["challenge_id"]
    return {"challenge_id": sent[-1][2], "code": sent[-1][1]}


def set_password(
    client,
    sent,
    password=PASSWORD,
    email="friend@example.com",
    return_to="/me",
    intent="register",
):
    proof = password_code(client, sent, email, return_to, intent)
    if intent == "reset_password":
        verification = client.post("/api/auth/verify-code", json=proof)
        assert verification.status_code == 200
        response = client.post(
            "/api/auth/reset-password",
            json={
                "challenge_id": proof["challenge_id"],
                "reset_token": verification.json()["reset_token"],
                "password": password,
                "confirm_password": password,
            },
        )
        assert response.status_code == 200
        assert (
            client.post(
                "/api/auth/login", json={"email": email, "password": password}
            ).status_code
            == 200
        )
        return {
            "user": client.get("/api/auth/me").json()["user"],
            "return_to": return_to,
        }, proof
    response = client.post(
        "/api/auth/verify-code", json={**proof, "password": password}
    )
    assert response.status_code == 200, response.text
    return response.json(), proof


def test_password_registration_claims_guest_and_logs_in_without_email(mailbox):
    client, sent, original, factory, _, _, app = mailbox
    original.base_url = "http://localhost:8000"
    rid, _, guest, _ = anonymous_game(original, app)
    client.cookies.update(original.cookies)
    created, _ = set_password(client, sent, return_to=f"/result/{rid}")
    user_id = created["user"]["id"]
    assert len(client.get("/api/me/history").json()["results"]) == 1
    with factory() as db:
        stored = db.get(EmailIdentity, "friend@example.com").password_hash
        assert stored.startswith("scrypt$32768$8$3$")
        assert PASSWORD not in stored
    assert PASSWORD not in str(created)
    client.post("/api/auth/logout")
    mail_count = len(sent)
    response = client.post(
        "/api/auth/login",
        json={
            "email": "Friend@Example.COM",
            "password": PASSWORD,
            "return_to": f"/result/{rid}",
        },
    )
    assert response.status_code == 200
    assert response.json()["return_to"] == f"/result/{rid}"
    assert "HttpOnly" in response.headers["set-cookie"]
    assert len(sent) == mail_count
    assert client.get("/api/auth/me").json()["user"]["id"] == user_id
    assert len(client.get("/api/me/history").json()["results"]) == 1
    guest.close()


def test_wrong_and_unknown_credentials_share_error_and_login_is_limited(mailbox):
    client, sent, _, factory, _, _, _ = mailbox
    set_password(client, sent)
    client.post("/api/auth/logout")
    missing = client.post(
        "/api/auth/login", json={"email": "missing@example.com", "password": PASSWORD}
    )
    wrong = client.post(
        "/api/auth/login", json={"email": "friend@example.com", "password": "wrong"}
    )
    assert missing.status_code == wrong.status_code == 401
    assert missing.json() == wrong.json() == {"detail": "邮箱或密码不正确"}
    assert client.get("/api/auth/me").json()["user"] is None
    for _ in range(9):
        assert (
            client.post(
                "/api/auth/login",
                json={"email": "friend@example.com", "password": "wrong"},
            ).status_code
            == 401
        )
    assert (
        client.post(
            "/api/auth/login",
            json={"email": "friend@example.com", "password": PASSWORD},
        ).status_code
        == 429
    )
    with factory() as db:
        assert db.get(EmailIdentity, "missing@example.com") is None


def test_legacy_code_account_can_set_password_without_losing_identity(mailbox):
    client, sent, _, factory, _, _, _ = mailbox
    proof = request_code(client, sent)
    legacy = client.post("/api/auth/verify-code", json=proof).json()["user"]
    client.post("/api/auth/logout")
    assert (
        client.post(
            "/api/auth/login", json={"email": legacy["email"], "password": PASSWORD}
        ).status_code
        == 401
    )
    with transaction(factory) as db:
        db.get(EmailChallenge, proof["challenge_id"]).expires_at -= 61
    updated, _ = set_password(client, sent, intent="reset_password")
    assert updated["user"]["id"] == legacy["id"]
    client.post("/api/auth/logout")
    assert (
        client.post(
            "/api/auth/login", json={"email": legacy["email"], "password": PASSWORD}
        ).status_code
        == 200
    )
    assert client.get("/api/auth/me").json()["billing"]["free_remaining"] == 3


def test_reset_requires_owned_code_and_revokes_old_sessions(mailbox):
    client, sent, _, factory, _, _, app = mailbox
    original, first = set_password(client, sent)
    old_device = TestClient(
        app, base_url="http://localhost:8000", client=("127.0.0.1", 50002)
    )
    old_device.cookies.update(client.cookies)
    with transaction(factory) as db:
        db.get(EmailChallenge, first["challenge_id"]).expires_at -= 61
    proof = password_code(client, sent, intent="reset_password")
    new_password = "A different password!"
    stranger = TestClient(
        app, base_url="http://localhost:8000", client=("127.0.0.1", 50003)
    )
    assert (
        stranger.post(
            "/api/auth/verify-code", json={**proof, "password": new_password}
        ).status_code
        == 400
    )
    wrong = {
        **proof,
        "code": "000000" if proof["code"] != "000000" else "111111",
        "password": new_password,
    }
    assert client.post("/api/auth/verify-code", json=wrong).status_code == 400
    verification = client.post("/api/auth/verify-code", json=proof)
    assert verification.status_code == 200
    assert old_device.get("/api/auth/me").json()["user"]["id"] == original["user"]["id"]
    response = client.post(
        "/api/auth/reset-password",
        json={
            "challenge_id": proof["challenge_id"],
            "reset_token": verification.json()["reset_token"],
            "password": new_password,
            "confirm_password": new_password,
        },
    )
    assert response.status_code == 200
    assert client.get("/api/auth/me").json()["user"] is None
    assert old_device.get("/api/auth/me").json()["user"] is None
    assert (
        client.post(
            "/api/auth/verify-code", json={**proof, "password": PASSWORD}
        ).status_code
        == 400
    )
    client.post("/api/auth/logout")
    assert (
        client.post(
            "/api/auth/login",
            json={"email": "friend@example.com", "password": PASSWORD},
        ).status_code
        == 401
    )
    assert (
        client.post(
            "/api/auth/login",
            json={"email": "friend@example.com", "password": new_password},
        ).status_code
        == 200
    )
    with factory() as db:
        assert (
            len(
                list(
                    db.scalars(
                        select(AuthSession).where(AuthSession.revoked_at.is_(None))
                    )
                )
            )
            == 1
        )
    old_device.close()
    stranger.close()


def test_registration_cannot_overwrite_existing_password_and_reset_cannot_register(
    mailbox,
):
    client, sent, _, factory, _, _, _ = mailbox
    # Another registration finishes after this browser has received its code.
    proof = password_code(client, sent)
    with transaction(factory) as db:
        user = User(email="friend@example.com", nickname="Friend")
        db.add(user)
        db.flush()
        stored = hash_password(PASSWORD)
        db.add(EmailIdentity(email=user.email, user_id=user.id, password_hash=stored))
    response = client.post(
        "/api/auth/verify-code", json={**proof, "password": "Changed password!"}
    )
    assert response.status_code == 409
    with factory() as db:
        assert db.get(EmailIdentity, "friend@example.com").password_hash == stored
    requested = client.post(
        "/api/auth/request-code",
        json={"email": "new@example.com", "intent": "reset_password"},
    )
    assert requested.status_code == 200
    proof = {"challenge_id": requested.json()["challenge_id"], "code": "000000"}
    assert (
        client.post(
            "/api/auth/verify-code", json={**proof, "password": PASSWORD}
        ).status_code
        == 400
    )
    with factory() as db:
        assert db.get(EmailIdentity, "new@example.com") is None
        assert db.scalar(select(User).where(User.email == "new@example.com")) is None


@pytest.mark.parametrize("kind", ["password", "legacy_code", "google"])
def test_duplicate_registration_rejected_before_sending_code(mailbox, kind):
    client, sent, _, factory, _, _, _ = mailbox
    with transaction(factory) as db:
        user = User(
            email="friend@example.com",
            nickname="Friend",
            google_subject="google-existing" if kind == "google" else None,
        )
        db.add(user)
        db.flush()
        user_id = user.id
        if kind != "google":
            db.add(
                EmailIdentity(
                    email=user.email,
                    user_id=user.id,
                    password_hash=hash_password(PASSWORD)
                    if kind == "password"
                    else None,
                )
            )
    response = client.post(
        "/api/auth/request-code",
        json={
            "email": " Friend@Example.COM ",
            "intent": "register",
            "password": PASSWORD,
            "return_to": "/me",
        },
    )
    assert response.status_code == 409
    assert response.json() == {"detail": "邮箱已注册，请登录或设置密码"}
    assert sent == []
    with factory() as db:
        assert list(db.scalars(select(EmailChallenge))) == []
        assert [user.id for user in db.scalars(select(User))] == [user_id]
    # The rejected registration must not block the real password setup flow.
    assert (
        client.post(
            "/api/auth/request-code",
            json={
                "email": "friend@example.com",
                "intent": "reset_password",
            },
        ).status_code
        == 200
    )
    assert len(sent) == 1


def test_registered_email_is_rejected_even_during_code_cooldown(mailbox):
    client, sent, *_ = mailbox
    set_password(client, sent)
    client.post("/api/auth/logout")
    count = len(sent)
    response = client.post(
        "/api/auth/request-code",
        json={
            "email": "friend@example.com",
            "intent": "register",
            "password": PASSWORD,
        },
    )
    assert response.status_code == 409
    assert len(sent) == count


@pytest.mark.parametrize("intent", ["register"])
def test_password_is_required_for_registration_or_reset(mailbox, intent):
    client, sent, *_ = mailbox
    proof = password_code(client, sent, intent=intent)
    assert client.post("/api/auth/verify-code", json=proof).status_code == 422
    assert client.get("/api/auth/me").json()["user"] is None


@pytest.mark.parametrize(
    "body",
    [
        {"email": "not-an-email", "password": PASSWORD},
        {"email": "new@example.com", "password": "p@55"},
        {"email": "new@example.com"},
    ],
)
def test_registration_checks_input_before_sending_email(mailbox, body):
    client, sent, _, factory, *_ = mailbox
    response = client.post(
        "/api/auth/request-code", json={**body, "intent": "register"}
    )
    assert response.status_code == 422
    assert all("input" not in error for error in response.json()["detail"])
    if "password" in body:
        assert body["password"] not in response.text
    assert sent == []
    with factory() as db:
        assert list(db.scalars(select(EmailChallenge))) == []
        assert list(db.scalars(select(User))) == []


def test_registration_accepts_eight_character_password_after_verification(mailbox):
    client, sent, *_ = mailbox
    response = client.post(
        "/api/auth/request-code",
        json={
            "email": "new@example.com",
            "password": "Eight123",
            "intent": "register",
        },
    )
    assert response.status_code == 200
    assert client.get("/api/auth/me").json()["user"] is None
    response = client.post(
        "/api/auth/verify-code",
        json={
            "challenge_id": sent[-1][2],
            "code": sent[-1][1],
            "password": "Eight123",
        },
    )
    assert response.status_code == 200
    client.post("/api/auth/logout")
    assert (
        client.post(
            "/api/auth/login", json={"email": "new@example.com", "password": "Eight123"}
        ).status_code
        == 200
    )


def test_verified_google_account_can_set_password_without_creating_another_user(
    mailbox,
):
    client, sent, _, factory, _, _, _ = mailbox
    with transaction(factory) as db:
        user = User(
            email="friend@example.com",
            nickname="Friend",
            google_subject="verified-google-id",
        )
        db.add(user)
        db.flush()
        user_id = user.id
    updated, _ = set_password(client, sent, intent="reset_password")
    assert updated["user"]["id"] == user_id
    client.post("/api/auth/logout")
    assert (
        client.post(
            "/api/auth/login",
            json={"email": "friend@example.com", "password": PASSWORD},
        ).status_code
        == 200
    )
    assert client.get("/api/auth/me").json()["user"]["id"] == user_id


def test_password_login_works_without_email_delivery_but_rejects_plain_http(mailbox):
    from dataclasses import replace

    client, sent, _, _, _, identity, app = mailbox
    set_password(client, sent)
    client.post("/api/auth/logout")
    identity.email.settings = replace(identity.email.settings, mode="disabled")
    state = client.get("/api/auth/me").json()
    assert state["password_enabled"] and not state["email_enabled"]
    assert (
        client.post(
            "/api/auth/login",
            json={"email": "friend@example.com", "password": PASSWORD},
        ).status_code
        == 200
    )
    remote = TestClient(
        app, base_url="http://games.example", client=("203.0.113.2", 50001)
    )
    assert remote.get("/api/auth/me").json()["password_enabled"] is False
    assert (
        remote.post(
            "/api/auth/login",
            json={"email": "friend@example.com", "password": PASSWORD},
        ).status_code
        == 503
    )
    remote.close()


@pytest.mark.parametrize(
    "path,body",
    [
        ("/api/auth/login", {"email": "friend@example.com", "password": "p" * 129}),
        (
            "/api/auth/verify-code",
            {"challenge_id": "0" * 36, "code": "123456", "password": "p@55"},
        ),
    ],
)
def test_password_validation_does_not_echo_plaintext(mailbox, path, body):
    client, *_ = mailbox
    response = client.post(path, json=body)
    assert response.status_code == 422
    assert body["password"] not in response.text
    assert all("input" not in error for error in response.json()["detail"])


def test_password_migration_is_additive_for_existing_email_accounts(mailbox):
    client, sent, _, factory, _, _, _ = mailbox
    proof = request_code(client, sent)
    user = client.post("/api/auth/verify-code", json=proof).json()["user"]
    engine = factory.kw["bind"]
    with engine.begin() as connection:
        connection.exec_driver_sql(
            "ALTER TABLE email_identities DROP COLUMN password_hash"
        )
    migrate(engine)
    migrate(engine)
    assert next(
        c
        for c in inspect(engine).get_columns("email_identities")
        if c["name"] == "password_hash"
    )["nullable"]
    with factory() as db:
        credential = db.get(EmailIdentity, user["email"])
        assert credential.user_id == user["id"]
        assert credential.password_hash is None
        assert db.execute(text("PRAGMA foreign_key_check")).fetchall() == []
