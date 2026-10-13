# Imported pytest fixtures intentionally share their names with test parameters.
# ruff: noqa: F811
import time
from dataclasses import replace

from app.migrations import migrate
from app.models import AuthSession, EmailChallenge, EmailIdentity, User
from app.service import transaction
from fastapi.testclient import TestClient
from sqlalchemy import select
from test_auth import setup  # noqa: F401
from test_email_auth import mailbox  # noqa: F401
from test_password_auth import PASSWORD, password_code, set_password


def verify_reset(client, sent):
    proof = password_code(client, sent, intent="reset_password")
    result = client.post("/api/auth/verify-code", json=proof)
    assert result.status_code == 200
    return {
        "challenge_id": proof["challenge_id"],
        "reset_token": result.json()["reset_token"],
        "password": "New password 2026!",
        "confirm_password": "New password 2026!",
    }


def test_known_unknown_delivery_failure_and_cooldown_share_acknowledgement(mailbox):
    client, sent, _, factory, _, identity, _ = mailbox
    set_password(client, sent)
    sent.clear()
    unknown = client.post(
        "/api/auth/request-code",
        json={"email": "unknown@example.com", "intent": "reset_password"},
    )
    assert unknown.status_code == 200 and sent == []
    known = client.post(
        "/api/auth/request-code",
        json={"email": "friend@example.com", "intent": "reset_password"},
    )
    assert known.status_code == 200 and len(sent) == 1
    assert {k: v for k, v in known.json().items() if k != "challenge_id"} == {
        k: v for k, v in unknown.json().items() if k != "challenge_id"
    }
    for email in ["unknown@example.com", "friend@example.com"]:
        assert (
            client.post(
                "/api/auth/request-code",
                json={"email": email, "intent": "reset_password"},
            ).status_code
            == 200
        )
    assert len(sent) == 1
    with transaction(factory) as db:
        for record in db.scalars(
            select(EmailChallenge).where(EmailChallenge.intent == "reset_password")
        ):
            record.expires_at -= 61
    identity.email.deliver = lambda *args: (_ for _ in ()).throw(
        OSError("private provider failure")
    )
    failed = client.post(
        "/api/auth/request-code",
        json={"email": "friend@example.com", "intent": "reset_password"},
    )
    assert failed.status_code == 200
    assert failed.json()["message"] == known.json()["message"]
    with factory() as db:
        assert db.get(EmailChallenge, failed.json()["challenge_id"]).consumed_at
        assert len(list(db.scalars(select(User)))) == 1


def test_verification_changes_no_password_and_proof_is_bound_expiring_and_single_use(
    mailbox,
):
    client, sent, _, factory, _, _, app = mailbox
    created, _ = set_password(client, sent)
    other = TestClient(
        app, base_url="http://localhost:8000", client=("127.0.0.1", 50001)
    )
    other.cookies.update(client.cookies)
    with factory() as db:
        original = db.get(EmailIdentity, "friend@example.com").password_hash
    payload = verify_reset(client, sent)
    with factory() as db:
        challenge = db.get(EmailChallenge, payload["challenge_id"])
        assert challenge.reset_token_hash != payload["reset_token"]
        assert challenge.reset_expires_at - int(time.time()) in range(295, 301)
        assert db.get(EmailIdentity, "friend@example.com").password_hash == original
    stranger = TestClient(
        app, base_url="http://localhost:8000", client=("127.0.0.1", 50002)
    )
    assert stranger.post("/api/auth/reset-password", json=payload).status_code == 400
    assert (
        client.post(
            "/api/auth/reset-password", json={**payload, "reset_token": "x" * 43}
        ).status_code
        == 400
    )
    assert (
        client.post(
            "/api/auth/reset-password",
            json={**payload, "confirm_password": "Other password!"},
        ).status_code
        == 422
    )
    response = client.post("/api/auth/reset-password", json=payload)
    assert response.status_code == 200
    assert response.json()["message"] == "Password updated successfully."
    assert other.get("/api/auth/me").json()["user"] is None
    assert client.get("/api/auth/me").json()["user"] is None
    assert client.post("/api/auth/reset-password", json=payload).status_code == 400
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
            json={"email": "friend@example.com", "password": payload["password"]},
        ).status_code
        == 200
    )
    assert client.get("/api/auth/me").json()["user"]["id"] == created["user"]["id"]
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
    other.close()
    stranger.close()


def test_expired_proof_wrong_purpose_and_five_wrong_codes_cannot_reset(mailbox):
    client, sent, _, factory, *_ = mailbox
    signup = password_code(client, sent)
    bogus = {
        "challenge_id": signup["challenge_id"],
        "reset_token": "x" * 43,
        "password": PASSWORD,
        "confirm_password": PASSWORD,
    }
    assert client.post("/api/auth/reset-password", json=bogus).status_code == 400
    assert (
        client.post(
            "/api/auth/verify-code", json={**signup, "password": PASSWORD}
        ).status_code
        == 200
    )
    proof = password_code(client, sent, intent="reset_password")
    wrong = {**proof, "code": "000000" if proof["code"] != "000000" else "111111"}
    for _ in range(5):
        assert client.post("/api/auth/verify-code", json=wrong).status_code == 400
    assert client.post("/api/auth/verify-code", json=proof).status_code == 400
    with transaction(factory) as db:
        db.get(EmailChallenge, proof["challenge_id"]).expires_at -= 61
    payload = verify_reset(client, sent)
    with transaction(factory) as db:
        db.get(EmailChallenge, payload["challenge_id"]).reset_expires_at = (
            int(time.time()) - 1
        )
    assert client.post("/api/auth/reset-password", json=payload).status_code == 400


def test_reset_invalidates_other_devices_pending_codes_and_verified_proofs(mailbox):
    client, sent, _, factory, _, _, app = mailbox
    set_password(client, sent)
    first = verify_reset(client, sent)
    device = TestClient(
        app, base_url="http://localhost:8000", client=("127.0.0.1", 50002)
    )
    with transaction(factory) as db:
        db.get(EmailChallenge, first["challenge_id"]).expires_at -= 61
    second = verify_reset(device, sent)
    with transaction(factory) as db:
        db.get(EmailChallenge, second["challenge_id"]).expires_at -= 61
    pending = password_code(client, sent, intent="reset_password")
    assert device.post("/api/auth/reset-password", json=second).status_code == 200
    assert client.post("/api/auth/reset-password", json=first).status_code == 400
    assert client.post("/api/auth/verify-code", json=pending).status_code == 400
    device.close()


def test_preview_reset_email_and_additive_migration(mailbox, tmp_path):
    client, sent, _, factory, _, identity, _ = mailbox
    set_password(client, sent)
    identity.email.settings = replace(
        identity.email.settings, mode="preview", preview_dir=tmp_path
    )
    identity.email.deliver = identity.email.send
    response = client.post(
        "/api/auth/request-code",
        json={"email": "friend@example.com", "intent": "reset_password"},
    )
    from email import policy
    from email.parser import BytesParser

    message = BytesParser(policy=policy.default).parsebytes(
        (tmp_path / (response.json()["challenge_id"] + ".eml")).read_bytes()
    )
    assert str(message["Subject"]) == "Reset your Piksy password"
    assert "10 minutes" in message.get_content()
    engine = factory.kw["bind"]
    with engine.begin() as connection:
        # Reproduce the previous schema, including its existing data. SQLite
        # cannot DROP a column participating in a table-level foreign key.
        columns = "id,email,guest_identity_id,code_hash,return_to,intent,expires_at,attempts,consumed_at,created_at"
        connection.exec_driver_sql("""CREATE TABLE email_challenges_legacy (
            id VARCHAR(36) PRIMARY KEY, email VARCHAR(254) NOT NULL,
            guest_identity_id VARCHAR(36) NOT NULL REFERENCES guest_identities(id),
            code_hash VARCHAR(64) NOT NULL, return_to VARCHAR(512) NOT NULL,
            intent VARCHAR(20) NOT NULL, expires_at INTEGER NOT NULL,
            attempts INTEGER NOT NULL, consumed_at DATETIME, created_at DATETIME NOT NULL)""")
        connection.exec_driver_sql(
            f"INSERT INTO email_challenges_legacy ({columns}) SELECT {columns} FROM email_challenges"
        )
        connection.exec_driver_sql("DROP TABLE email_challenges")
        connection.exec_driver_sql(
            "ALTER TABLE email_challenges_legacy RENAME TO email_challenges"
        )
    migrate(engine)
    migrate(engine)
    with factory() as db:
        record = db.get(EmailChallenge, response.json()["challenge_id"])
        assert record.intent == "reset_password" and record.reset_token_hash is None
        assert db.get(EmailIdentity, "friend@example.com").password_hash is not None
