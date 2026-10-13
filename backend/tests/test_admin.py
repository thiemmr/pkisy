# ruff: noqa: F811
"""Real session and DB gift tests. No external mail, payments, or models."""

import secrets
import time
from concurrent.futures import ThreadPoolExecutor
from uuid import uuid4

import pytest
from app import service
from app.migrations import migrate
from app.models import (
    AuthSession,
    BillingGiftMembership,
    BillingGrant,
    BillingSubscription,
    RoomCharge,
    User,
    now,
)
from fastapi.testclient import TestClient
from sqlalchemy import func, select
from test_auth import login, setup  # noqa: F401
from test_billing import balance, create


@pytest.fixture
def accounts(setup):
    admin, factory, google, identity, app = setup
    actor = login(admin, google)
    identity.admin_user_ids = frozenset({actor["id"]})
    token = secrets.token_urlsafe(32)
    with service.transaction(factory) as db:
        user = User(email="recipient@example.com", nickname="Recipient")
        db.add(user)
        db.flush()
        db.add(
            AuthSession(
                user_id=user.id,
                token_hash=service.token_hash(token),
                expires_at=int(time.time()) + 3600,
            )
        )
        uid = user.id
    recipient = TestClient(app, follow_redirects=False)
    recipient.cookies.set("sg_session", token)
    yield admin, recipient, uid, factory, identity, app
    recipient.close()


def payload(uid, kind="games", amount=10):
    return {
        "request_id": str(uuid4()),
        "user_id": uid,
        "kind": kind,
        "amount": amount,
        "reason": "Customer support gift",
    }


def grant(admin, body):
    response = admin.post("/api/admin/grants", json=body)
    assert response.status_code == 200, response.text
    return response.json()


def test_permissions_lookup_and_csrf(accounts):
    admin, recipient, uid, factory, identity, app = accounts
    assert admin.get("/api/auth/me").json()["is_admin"] is True
    assert recipient.get("/api/auth/me").json()["is_admin"] is False
    anonymous = TestClient(app)
    try:
        for client, code in [(anonymous, 401), (recipient, 403)]:
            assert (
                client.get(
                    "/api/admin/users", params={"query": "recipient@example.com"}
                ).status_code
                == code
            )
            assert client.get("/api/admin/grants").status_code == code
            assert (
                client.post("/api/admin/grants", json=payload(uid)).status_code == code
            )
    finally:
        anonymous.close()
    data = admin.get(
        "/api/admin/users", params={"query": "RECIPIENT@example.com"}
    ).json()["users"]
    assert len(data) == 1 and data[0]["id"] == uid
    assert set(data[0]) == {"id", "email", "nickname", "status", "billing"}
    assert (
        admin.get("/api/admin/users", params={"query": uid}).json()["users"][0]["id"]
        == uid
    )
    assert (
        admin.get("/api/admin/users", params={"query": "unknown@example.com"}).json()[
            "users"
        ]
        == []
    )
    assert (
        admin.post(
            "/api/admin/grants",
            json=payload(uid),
            headers={"Origin": "https://evil.example"},
        ).status_code
        == 403
    )
    identity.admin_user_ids = frozenset()
    assert admin.post("/api/admin/grants", json=payload(uid)).status_code == 403
    with factory() as db:
        assert db.scalar(select(func.count()).select_from(BillingGrant)) == 0


def test_games_are_additive_once_and_usable_after_trial(accounts):
    admin, recipient, uid, factory, _, app = accounts
    for _ in range(3):
        assert create(recipient).status_code == 201
    assert create(recipient).status_code == 402
    body = payload(uid)
    first = grant(admin, body)
    assert first["grant"]["before_balance"]["pack_remaining"] == 0
    assert first["grant"]["after_balance"]["pack_remaining"] == 10
    assert grant(admin, body)["replayed"] is True
    assert balance(recipient)["pack_remaining"] == 10
    device = TestClient(app, cookies=dict(recipient.cookies))
    try:
        assert balance(device)["pack_remaining"] == 10
    finally:
        device.close()
    assert create(recipient).status_code == 201
    assert balance(recipient)["pack_remaining"] == 9
    assert (
        admin.post("/api/admin/grants", json={**body, "amount": 11}).status_code == 409
    )
    history = admin.get("/api/admin/grants", params={"user_id": uid}).json()["grants"]
    assert len(history) == 1 and history[0]["reason"] == body["reason"]
    assert history[0]["admin_user_id"] == admin.get("/api/auth/me").json()["user"]["id"]
    with factory() as db:
        assert db.scalar(select(func.count()).select_from(BillingGrant)) == 1


def test_plus_stacks_without_consuming_credits_and_expires(accounts):
    admin, recipient, uid, factory, _, _ = accounts
    for _ in range(3):
        create(recipient)
    grant(admin, payload(uid, "games", 4))
    body = payload(uid, "plus", 7)
    gifted = grant(admin, body)["grant"]["after_balance"]
    assert gifted["plus_active"] and gifted["subscription_plus_until"] is None
    assert gifted["plus_until"] == gifted["gift_plus_until"]
    assert grant(admin, body)["replayed"] is True
    assert balance(recipient)["plus_until"] == gifted["plus_until"]
    extended = grant(admin, payload(uid, "plus", 3))["grant"]["after_balance"]
    assert extended["plus_until"] == gifted["plus_until"] + 3 * 86400
    rid = create(recipient).json()["room"]["id"]
    assert balance(recipient)["pack_remaining"] == 4
    with service.transaction(factory) as db:
        assert db.get(RoomCharge, rid).source == "plus"
        db.get(BillingGiftMembership, uid).expires_at = int(time.time()) - 1
    assert not balance(recipient)["plus_active"]
    assert create(recipient).status_code == 201
    assert balance(recipient)["pack_remaining"] == 3


def test_plus_gift_preserves_paid_subscription(accounts):
    admin, recipient, uid, factory, _, _ = accounts
    paid_end = int(time.time()) + 30 * 86400
    with service.transaction(factory) as db:
        db.add(
            BillingSubscription(
                id="sub_paid",
                user_id=uid,
                status="active",
                period_end=paid_end,
                cancel_at_period_end=True,
                last_event_at=now(),
            )
        )
    gifted = grant(admin, payload(uid, "plus", 10))["grant"]["after_balance"]
    assert gifted["plus_until"] == paid_end + 10 * 86400
    assert gifted["subscription_plus_until"] == paid_end
    with factory() as db:
        sub = db.get(BillingSubscription, "sub_paid")
        assert sub.period_end == paid_end and sub.cancel_at_period_end
    migrate(factory.kw["bind"])
    migrate(factory.kw["bind"])
    assert balance(recipient)["plus_until"] == gifted["plus_until"]


@pytest.mark.parametrize(
    "changes",
    [
        {"amount": 0},
        {"amount": -1},
        {"amount": True},
        {"amount": 1.5},
        {"amount": 10001},
        {"kind": "plus", "amount": 3651},
        {"reason": "  "},
        {"admin_user_id": "forged"},
    ],
)
def test_invalid_grants_do_not_change_balance(accounts, changes):
    admin, recipient, uid, factory, _, _ = accounts
    before = balance(recipient)
    assert (
        admin.post("/api/admin/grants", json={**payload(uid), **changes}).status_code
        == 422
    )
    assert balance(recipient) == before
    with factory() as db:
        assert db.scalar(select(func.count()).select_from(BillingGrant)) == 0


def test_missing_disabled_target_and_revoked_session(accounts):
    admin, _, uid, factory, _, _ = accounts
    assert (
        admin.post("/api/admin/grants", json=payload(str(uuid4()))).status_code == 404
    )
    with service.transaction(factory) as db:
        db.get(User, uid).status = "DISABLED"
    assert admin.post("/api/admin/grants", json=payload(uid)).status_code == 409
    admin.post("/api/auth/logout")
    assert admin.post("/api/admin/grants", json=payload(uid)).status_code == 401


def test_parallel_retry_is_exactly_once(accounts):
    admin, recipient, uid, factory, _, app = accounts
    cookies, body = dict(admin.cookies), payload(uid, amount=20)

    def send(_):
        device = TestClient(app, cookies=cookies)
        try:
            response = device.post("/api/admin/grants", json=body)
            assert response.status_code == 200, response.text
            return response.json()["replayed"]
        finally:
            device.close()

    with ThreadPoolExecutor(max_workers=4) as pool:
        outcomes = list(pool.map(send, range(4)))
    assert outcomes.count(False) == 1
    assert balance(recipient)["pack_remaining"] == 20
    with factory() as db:
        assert db.scalar(select(func.count()).select_from(BillingGrant)) == 1


@pytest.mark.parametrize("kind", ["games", "plus"])
def test_audit_and_entitlement_rollback_together(accounts, monkeypatch, kind):
    admin, recipient, uid, factory, _, _ = accounts

    def fail(_):
        raise RuntimeError("receipt failure")

    monkeypatch.setattr("app.admin.receipt", fail)
    with pytest.raises(RuntimeError):
        admin.post("/api/admin/grants", json=payload(uid, kind))
    assert balance(recipient)["pack_remaining"] == 0
    with factory() as db:
        assert db.scalar(select(func.count()).select_from(BillingGrant)) == 0
        assert db.get(BillingGiftMembership, uid) is None


def test_grant_rate_limit(accounts):
    admin, _, uid, factory, identity, _ = accounts
    actor = admin.get("/api/auth/me").json()["user"]["id"]
    with service.transaction(factory) as db:
        for _ in range(60):
            identity.rate_limit(db, "admin-grant:" + actor, limit=60, seconds=600)
    assert admin.post("/api/admin/grants", json=payload(uid)).status_code == 429
