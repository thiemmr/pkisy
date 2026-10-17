# ruff: noqa: F811
# Pytest discovers the shared setup fixture through the explicit import below.
"""Quota and Paddle regressions; never contact a real payment provider."""

import hashlib
import hmac
import json
import secrets
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone

import httpx
import pytest
from app import billing, service
from app.migrations import migrate
from app.models import (
    BillingPurchase,
    BillingSubscription,
    Game,
    GuestIdentity,
    Participant,
    Room,
    RoomCharge,
    User,
)
from app.paddle_billing import PaddleSettings
from fastapi.testclient import TestClient
from sqlalchemy import func, select
from test_auth import anonymous_game, login, setup  # noqa: F401


def create(client, token=None):
    return client.post(
        "/api/rooms",
        json={
            "title": "额度测试",
            "nickname": "房主",
            "session_token": token or secrets.token_urlsafe(32),
        },
    )


def balance(client):
    result = client.get("/api/billing")
    assert result.status_code == 200, result.text
    return result.json()


def test_anonymous_one_room_and_retry_is_free(setup):
    client, factory, _, _, _ = setup
    token = secrets.token_urlsafe(32)
    first = create(client, token).json()["room"]
    assert create(client, token).json()["room"]["id"] == first["id"]
    assert balance(client)["free_total"] == 1
    assert balance(client)["free_remaining"] == 0
    denied = create(client)
    assert denied.status_code == 402
    assert denied.headers["X-Error-Code"] == "creation_credit_required"
    assert create(client, token).status_code == 201
    assert client.get("/api/rooms/" + first["id"]).status_code == 200
    with factory() as db:
        assert db.scalar(select(func.count()).select_from(Room)) == 1
        assert db.scalar(select(func.count()).select_from(RoomCharge)) == 1


def test_guest_claim_usage_once_cross_device_and_logout_no_reset(setup):
    client, factory, google, _, app = setup
    create(client)
    user = login(client, google)
    assert balance(client)["free_remaining"] == 2
    for _ in range(3):
        client.get("/api/auth/me")
    assert balance(client)["free_used"] == 1
    client.post("/api/auth/logout")
    assert balance(client)["free_remaining"] == 0
    assert create(client).status_code == 402
    login(client, google)
    assert balance(client)["free_remaining"] == 2
    create(client)
    assert balance(client)["free_used"] == 2
    device = TestClient(app, follow_redirects=False)
    login(device, google)
    assert balance(device)["free_remaining"] == 1
    assert create(device).status_code == 201
    assert create(client).status_code == 402
    with factory() as db:
        assert db.scalar(select(func.count()).select_from(User)) == 1
        assert all(p.user_id == user["id"] for p in db.scalars(select(Participant)))
    device.close()


def test_failed_creation_rolls_back_room_and_credit(setup, monkeypatch):
    client, factory, _, _, _ = setup
    balance(client)
    original = service.snapshot

    def fail(*args, **kwargs):
        raise RuntimeError("simulated room response failure")

    monkeypatch.setattr(service, "snapshot", fail)
    with pytest.raises(RuntimeError):
        create(client)
    monkeypatch.setattr(service, "snapshot", original)
    assert balance(client)["free_remaining"] == 1
    with factory() as db:
        assert db.scalar(select(func.count()).select_from(Room)) == 0
        assert db.scalar(select(func.count()).select_from(Game)) == 0
        assert db.scalar(select(func.count()).select_from(RoomCharge)) == 0


def test_exhausted_creator_can_join_friend_room_for_free(setup):
    client, _, _, _, app = setup
    create(client)
    friend = TestClient(app)
    rid = create(friend).json()["room"]["id"]
    assert (
        client.post(
            f"/api/rooms/{rid}/participants", json={"nickname": "免费好友"}
        ).status_code
        == 201
    )
    assert balance(client)["remaining"] == 0
    assert balance(friend)["remaining"] == 0
    friend.close()


def test_pack_plus_priority_expiry_and_replay(setup):
    client, factory, google, _, _ = setup
    user = login(client, google)
    first = create(client).json()["room"]
    with service.transaction(factory) as db:
        current_user = db.get(User, user["id"])
        billing.wallet(db, user=current_user).paid_balance = 10
        db.add(
            BillingSubscription(
                id="sub_test",
                user_id=user["id"],
                status="active",
                period_end=int(time.time()) + 3600,
                last_event_at=datetime.now(timezone.utc),
            )
        )
    assert create(client).status_code == 201
    assert balance(client)["pack_remaining"] == 10
    assert balance(client)["free_remaining"] == 2
    with factory() as db:
        gid = db.get(Room, first["id"]).game_id
    token = secrets.token_urlsafe(32)
    replay = client.post(f"/api/me/games/{gid}/replay", json={"request_token": token})
    assert replay.status_code == 201
    assert replay.json()["room"]["id"] != first["id"]
    assert (
        client.post(
            f"/api/me/games/{gid}/replay", json={"request_token": token}
        ).json()["room"]["id"]
        == replay.json()["room"]["id"]
    )
    with service.transaction(factory) as db:
        db.get(BillingSubscription, "sub_test").period_end = int(time.time()) - 1
    for _ in range(3):
        assert create(client).status_code == 201
    assert balance(client)["pack_remaining"] == 9
    assert balance(client)["free_remaining"] == 0


def test_parallel_last_credit_only_one_success(setup):
    client, _, _, _, app = setup
    balance(client)
    cookies = dict(client.cookies)

    def attempt(_):
        other = TestClient(app, cookies=cookies)
        try:
            return create(other).status_code
        finally:
            other.close()

    with ThreadPoolExecutor(max_workers=4) as pool:
        statuses = list(pool.map(attempt, range(4)))
    assert statuses.count(201) == 1
    assert statuses.count(402) == 3
    assert balance(client)["free_used"] == 1


def test_migration_backfills_owned_rooms_once_and_preserves_credentials(setup):
    client, factory, _, _, app = setup
    rid = create(client).json()["room"]["id"]
    with service.transaction(factory) as db:
        db.delete(db.get(RoomCharge, rid))
        guest = db.scalar(select(GuestIdentity))
        billing.wallet(db, guest=guest).free_used = 0
        token_hash = db.scalar(select(Participant.token_hash))
    migrate(app.state.identity.factory.kw["bind"])
    migrate(app.state.identity.factory.kw["bind"])
    assert balance(client)["free_used"] == 1
    with factory() as db:
        assert db.scalar(select(Participant.token_hash)) == token_hash


@pytest.fixture(params=["sandbox", "production"])
def paddle(setup, request):
    client, factory, google, _, app = setup
    user = login(client, google)
    payments = app.state.payments
    payments.settings = PaddleSettings(
        request.param,
        "pdl_sdbx_test_server_secret"
        if request.param == "sandbox"
        else "pdl_live_test_server_secret",
        "test_public_client_token"
        if request.param == "sandbox"
        else "live_public_client_token",
        "webhook-secret",
        "pri_pack",
        "pri_plus",
    )
    requests = []

    def transport(request):
        expected_host = (
            "sandbox-api.paddle.com"
            if payments.settings.environment == "sandbox"
            else "api.paddle.com"
        )
        assert request.url.host == expected_host
        assert request.headers["Authorization"] == "Bearer " + payments.settings.api_key
        assert request.headers["Paddle-Version"] == "1"
        requests.append(request)
        if request.method == "GET":
            plus = request.url.path.endswith("pri_plus")
            return httpx.Response(
                200,
                json={
                    "data": {
                        "status": "active",
                        "unit_price": {
                            "amount": "999" if plus else "499",
                            "currency_code": "USD",
                        },
                        "billing_cycle": {"interval": "month", "frequency": 1}
                        if plus
                        else None,
                    }
                },
            )
        if request.url.path.endswith("/cancel"):
            return httpx.Response(
                200, json={"data": {"scheduled_change": {"action": "cancel"}}}
            )
        return httpx.Response(201, json={"data": {"id": "txn_" + str(len(requests))}})

    payments.transport = httpx.MockTransport(transport)
    return client, factory, user, payments, requests


def purchase(paddle, kind="pack"):
    client, factory, _user, _, _ = paddle
    token = secrets.token_urlsafe(32)
    response = client.post(
        "/api/billing/checkout", json={"kind": kind, "request_token": token}
    )
    assert response.status_code == 200, response.text
    with factory() as db:
        order = db.scalar(
            select(BillingPurchase).where(
                BillingPurchase.transaction_id == response.json()["transaction_id"]
            )
        )
    return order, response.json(), token


def notification(
    order, eid=None, kind="transaction.completed", status="completed", occurred=None
):
    return {
        "event_id": eid or "evt_" + secrets.token_hex(10),
        "event_type": kind,
        "occurred_at": occurred or datetime.now(timezone.utc).isoformat(),
        "data": {
            "id": order.transaction_id,
            "status": status,
            "custom_data": {"purchase_id": order.id, "user_id": order.user_id},
            "items": [{"quantity": 1, "price": {"id": order.price_id}}],
        },
    }


def deliver(paddle, event, ts=None, bad=False):
    client, _, _, settings, _ = paddle
    body = json.dumps(event).encode()
    ts = str(ts or int(time.time()))
    signature = hmac.new(
        settings.settings.webhook_secret.encode(),
        ts.encode() + b":" + body,
        hashlib.sha256,
    ).hexdigest()
    return client.post(
        "/api/billing/paddle/webhook",
        content=body,
        headers={"Paddle-Signature": f"ts={ts};h1={'0' * 64 if bad else signature}"},
    )


def test_checkout_and_webhook_only_fulfill_once(paddle):
    client, _, _, _, requests = paddle
    order, checkout, token = purchase(paddle)
    assert (
        client.get("/api/billing/config").json()["client_token"]
        == paddle[3].settings.client_token
    )
    assert checkout["email"] == paddle[2]["email"]
    assert checkout["price_id"] == order.price_id
    assert checkout["purchase_id"] == order.id
    assert "server-secret" not in json.dumps(checkout)
    assert balance(client)["pack_remaining"] == 0
    assert (
        client.post(
            "/api/billing/checkout", json={"kind": "pack", "request_token": token}
        ).json()["transaction_id"]
        == order.transaction_id
    )
    assert len(requests) == 2
    event = notification(order)
    assert deliver(paddle, event, bad=True).status_code == 401
    assert deliver(paddle, event, ts=int(time.time()) - 301).status_code == 401
    assert balance(client)["pack_remaining"] == 0
    assert deliver(paddle, event).status_code == 200
    assert deliver(paddle, event).status_code == 200
    assert deliver(paddle, notification(order)).status_code == 200
    assert balance(client)["pack_remaining"] == 10
    assert client.post(
        "/api/billing/checkout", json={"kind": "pack", "request_token": token}
    ).json() == {"completed": True, "purchase_id": order.id}


@pytest.mark.parametrize("mutate", ["price", "quantity", "owner", "transaction"])
def test_webhook_rejects_mismatched_payment(paddle, mutate):
    client, *_ = paddle
    order, _, _ = purchase(paddle)
    event = notification(order)
    if mutate == "price":
        event["data"]["items"][0]["price"]["id"] = "pri_other"
    if mutate == "quantity":
        event["data"]["items"][0]["quantity"] = 10
    if mutate == "owner":
        event["data"]["custom_data"]["user_id"] = "another-user"
    if mutate == "transaction":
        event["data"]["id"] = "txn_fake"
    assert deliver(paddle, event).status_code == 400
    assert balance(client)["pack_remaining"] == 0


def test_plus_out_of_order_cancel_and_failed_renewal(paddle):
    client, factory, _user, _, requests = paddle
    order, _, _ = purchase(paddle, "plus")
    now = int(time.time())
    event = notification(order, kind="subscription.activated", status="active")
    event["data"]["id"] = "sub_local"
    event["data"]["current_billing_period"] = {
        "ends_at": datetime.fromtimestamp(now + 3600, timezone.utc).isoformat()
    }
    assert deliver(paddle, event).status_code == 200
    assert balance(client)["plus_active"]
    old = notification(
        order,
        kind="subscription.updated",
        status="canceled",
        occurred="2020-01-01T00:00:00Z",
    )
    old["data"]["id"] = "sub_local"
    assert deliver(paddle, old).status_code == 200
    assert balance(client)["plus_active"]
    assert client.post("/api/billing/subscription/cancel").status_code == 200
    assert json.loads(requests[-1].content)["effective_from"] == "next_billing_period"
    assert balance(client)["cancel_at_period_end"]
    assert balance(client)["plus_active"]
    assert create(client).status_code == 201
    overdue = notification(order, kind="subscription.past_due", status="past_due")
    overdue["data"]["id"] = "sub_local"
    overdue["data"]["current_billing_period"] = {
        "ends_at": datetime.fromtimestamp(now + 7200, timezone.utc).isoformat()
    }
    assert deliver(paddle, overdue).status_code == 200
    assert balance(client)["plus_until"] == now + 3600
    with service.transaction(factory) as db:
        db.get(BillingSubscription, "sub_local").period_end = now - 1
    assert not balance(client)["plus_active"]
    assert balance(client)["free_remaining"] == 3


def test_unconfigured_payments_and_authentication(setup):
    client, _factory, google, _, _app = setup
    assert not balance(client)["checkout_enabled"]
    request = {"kind": "pack", "request_token": secrets.token_urlsafe(32)}
    assert client.post("/api/billing/checkout", json=request).status_code == 401
    assert client.post("/api/billing/subscription/cancel").status_code == 401
    login(client, google)
    assert client.post("/api/billing/checkout", json=request).status_code == 503
    assert client.post("/api/billing/paddle/webhook", content=b"{}").status_code == 503
    assert create(client).status_code == 201
    assert balance(client)["pack_remaining"] == 0


def test_upstream_timeout_never_creates_second_transaction(paddle):
    client, factory, _, payments, _ = paddle
    original = payments.transport
    calls = []

    def transport(request):
        if request.method == "GET":
            return original.handle_request(request)
        calls.append(request)
        raise httpx.ReadTimeout("ambiguous upstream outcome", request=request)

    payments.transport = httpx.MockTransport(transport)
    token = secrets.token_urlsafe(32)
    body = {"kind": "pack", "request_token": token}
    assert client.post("/api/billing/checkout", json=body).status_code == 503
    assert client.post("/api/billing/checkout", json=body).status_code == 409
    assert len(calls) == 1
    with factory() as db:
        order = db.scalar(select(BillingPurchase))
        assert order.status == "CREATING"
        order.transaction_id = "txn_recovered"
    event = notification(order, kind="transaction.created", status="ready")
    assert deliver(paddle, event).status_code == 200
    assert (
        client.post("/api/billing/checkout", json=body).json()["transaction_id"]
        == "txn_recovered"
    )
    assert balance(client)["pack_remaining"] == 0


def test_exhausted_trial_preserves_full_result_and_public_share(setup):
    client, _, google, _, app = setup
    rid, _, friend, _ = anonymous_game(client, app)
    assert create(client).status_code == 402
    assert client.get(f"/api/rooms/{rid}/result").status_code == 200
    public = TestClient(app)
    assert public.get(f"/api/rooms/{rid}/share").status_code == 200
    login(client, google)
    assert balance(client)["remaining"] == 2
    assert create(client).status_code == 201
    assert create(client).status_code == 201
    assert client.get("/api/me/history").json()["results"][0]["room_id"] == rid
    assert balance(client)["remaining"] == 0
    assert client.get(f"/api/rooms/{rid}/result").status_code == 200
    friend.close()
    public.close()


def test_exhausted_trial_blocks_generation_without_calling_ai(setup, monkeypatch):
    client, _, _, _, app = setup
    create(client)
    from unittest.mock import AsyncMock

    generate = AsyncMock()
    monkeypatch.setattr(app.state.designer, "generate", generate)
    response = client.post(
        "/api/ai/games/generate", json={"user_prompt": "四个同学聚会，谁最可能创业"}
    )
    assert response.status_code == 402
    generate.assert_not_called()


def test_plus_has_no_monthly_creation_count_cap(setup):
    client, factory, google, _, _ = setup
    user = login(client, google)
    with service.transaction(factory) as db:
        billing.wallet(db, user=db.get(User, user["id"])).paid_balance = 7
        db.add(
            BillingSubscription(
                id="sub_unlimited",
                user_id=user["id"],
                status="active",
                period_end=int(time.time()) + 3600,
                last_event_at=datetime.now(timezone.utc),
            )
        )
    for _ in range(101):
        assert create(client).status_code == 201
    assert balance(client)["free_remaining"] == 3
    assert balance(client)["pack_remaining"] == 7


def test_price_configuration_must_match_advertised_plan(paddle):
    client, _factory, _, payments, _requests = paddle
    original = payments.transport

    def wrong_price(request):
        if request.method == "GET":
            return httpx.Response(
                200,
                json={
                    "data": {
                        "status": "active",
                        "unit_price": {"amount": "4999", "currency_code": "USD"},
                        "billing_cycle": None,
                    }
                },
            )
        raise AssertionError("Must not create an incorrectly priced transaction")

    payments.transport = httpx.MockTransport(wrong_price)
    body = {"kind": "pack", "request_token": secrets.token_urlsafe(32)}
    assert client.post("/api/billing/checkout", json=body).status_code == 503
    assert balance(client)["pack_remaining"] == 0
    payments.transport = original
    assert client.post("/api/billing/checkout", json=body).status_code == 200


def test_paid_plus_waits_for_subscription_without_duplicate_checkout(paddle):
    client, *_ = paddle
    order, _, _ = purchase(paddle, "plus")
    assert deliver(paddle, notification(order)).status_code == 200
    response = client.post(
        "/api/billing/checkout",
        json={"kind": "plus", "request_token": secrets.token_urlsafe(32)},
    )
    assert response.status_code == 409
    assert not balance(client)["plus_active"]


def test_imported_legacy_room_charges_creator_not_transferred_host(setup):
    client, factory, _, _, app = setup
    original_token, friend_token = secrets.token_urlsafe(32), secrets.token_urlsafe(32)
    with service.transaction(factory) as db:
        room, host = service.create_room(
            db, "旧房间", "创建者", "most_likely", original_token
        )
        friend, _ = service.join_room(db, room, "接任房主", friend_token)
        # Pre-existing legacy records may already have a transferred host.
        host.status, host.is_host = "LEFT", False
        friend.is_host = True
        room.host_participant_id = friend.id
        rid = room.id
        assert friend.is_host
    imported = client.post(
        "/api/auth/import-guest",
        json={"credentials": [{"room_id": rid, "token": friend_token}]},
    )
    assert imported.json()["imported"] == [rid]
    assert balance(client)["free_remaining"] == 1
    original = TestClient(app)
    assert (
        original.post(
            "/api/auth/import-guest",
            json={"credentials": [{"room_id": rid, "token": original_token}]},
        ).status_code
        == 200
    )
    assert balance(original)["free_remaining"] == 0
    with factory() as db:
        assert db.scalar(select(func.count()).select_from(RoomCharge)) == 1
    original.close()


@pytest.mark.parametrize("environment", [None, "", "typo"])
def test_explicit_payment_environment_is_required(monkeypatch, environment):
    if environment is None:
        monkeypatch.delenv("PADDLE_ENV", raising=False)
    else:
        monkeypatch.setenv("PADDLE_ENV", environment)
    with pytest.raises(ValueError, match="PADDLE_ENV"):
        PaddleSettings.from_env()
    with pytest.raises(ValueError):
        _ = PaddleSettings(environment=environment or "").base_url


@pytest.mark.parametrize("environment", ["sandbox", "production", "live"])
def test_payment_settings_select_matching_environment(monkeypatch, environment):
    sandbox = environment == "sandbox"
    values = {
        "PADDLE_ENV": environment,
        "PADDLE_API_KEY": "pdl_sdbx_fixture" if sandbox else "pdl_live_fixture",
        "PADDLE_CLIENT_TOKEN": "test_fixture" if sandbox else "live_fixture",
        "PADDLE_WEBHOOK_SECRET": "fixture-webhook-secret",
        "PADDLE_GAME_PACK_PRICE_ID": "pri_" + "a" * 26,
        "PADDLE_PLUS_MONTHLY_PRICE_ID": "pri_" + "b" * 26,
    }
    for key, value in values.items():
        monkeypatch.setenv(key, value)
    settings = PaddleSettings.from_env()
    assert settings.environment == ("sandbox" if sandbox else "production")
    assert settings.base_url == (
        "https://sandbox-api.paddle.com" if sandbox else "https://api.paddle.com"
    )
    assert settings.configured and settings.preview_configured
    for field, bad_value in (
        ("PADDLE_API_KEY", "pdl_live_mismatch" if sandbox else "pdl_sdbx_mismatch"),
        ("PADDLE_CLIENT_TOKEN", "live_mismatch" if sandbox else "test_mismatch"),
    ):
        with monkeypatch.context() as context:
            context.setenv(field, bad_value)
            with pytest.raises(ValueError) as error:
                PaddleSettings.from_env()
            assert field in str(error.value)
            assert bad_value not in str(error.value)
    for field in values.keys() - {"PADDLE_ENV"}:
        with monkeypatch.context() as context:
            context.setenv(field, "")
            assert not PaddleSettings.from_env().configured


@pytest.mark.parametrize(
    "field,value",
    [
        ("PADDLE_CLIENT_TOKEN", "live_do_not_echo"),
        ("PADDLE_API_KEY", "pdl_live_do_not_echo"),
        ("PADDLE_GAME_PACK_PRICE_ID", "pri_fake"),
    ],
)
def test_bad_sandbox_configuration_is_rejected_without_secret(
    monkeypatch, field, value
):
    monkeypatch.setenv("PADDLE_ENV", "sandbox")
    monkeypatch.setenv(field, value)
    with pytest.raises(ValueError) as error:
        PaddleSettings.from_env()
    assert value not in str(error.value)


@pytest.mark.parametrize(
    "country,expected",
    [
        ("US", "US"),
        ("jp", "JP"),
        ("KR", "KR"),
        ("ZZ", None),
        ("OTHERS", None),
        ("UNKNOWN", None),
        ("", None),
    ],
)
def test_public_config_contains_only_public_fields(paddle, country, expected):
    client, _, _, payments, _ = paddle
    response = client.get(
        "/api/billing/config", headers={"x-vercel-ip-country": country}
    )
    data = response.json()
    assert data["country_code"] == expected
    assert data["environment"] == payments.settings.environment
    assert data["price_ids"] == {"pack": "pri_pack", "plus": "pri_plus"}
    assert data["preview_enabled"] and data["checkout_enabled"]
    assert payments.settings.api_key not in response.text
    assert payments.settings.webhook_secret not in response.text
    assert response.headers["cache-control"] == "no-store"


def test_checkout_rejects_stale_displayed_price_before_creating_order(paddle):
    client, _, _, _, requests = paddle
    response = client.post(
        "/api/billing/checkout",
        json={
            "kind": "pack",
            "price_id": "pri_plus",
            "request_token": secrets.token_urlsafe(32),
        },
    )
    assert response.status_code == 409
    assert not requests


def test_purchase_status_is_owned_and_only_webhook_confirms(paddle, setup):
    client, _, _, _, requests = paddle
    order, _, _ = purchase(paddle)
    path = "/api/billing/purchases/" + order.id
    assert not client.get(path).json()["fulfilled"]
    assert client.get("/api/billing/purchases/missing").status_code == 404
    assert requests[0].headers["Paddle-Version"] == "1"
    assert deliver(paddle, notification(order)).status_code == 200
    assert client.get(path).json()["fulfilled"]
    outsider = TestClient(client.app, follow_redirects=False)
    assert outsider.get(path).status_code == 401
    login(outsider, setup[2], subject="another-payer")
    assert outsider.get(path).status_code == 404
    outsider.close()


def test_subscription_canceled_and_expired_preserve_pack_and_history(paddle):
    client, factory, _user, _, _ = paddle
    pack, _, _ = purchase(paddle)
    assert deliver(paddle, notification(pack)).status_code == 200
    order, _, _ = purchase(paddle, "plus")
    activated = notification(order, kind="subscription.activated", status="active")
    activated["data"]["id"] = "sub_lifecycle"
    activated["data"]["current_billing_period"] = {
        "ends_at": datetime.fromtimestamp(time.time() + 3600, timezone.utc).isoformat(),
    }
    assert deliver(paddle, activated).status_code == 200
    assert balance(client)["plus_active"]
    room = create(client).json()["room"]["id"]
    assert balance(client)["pack_remaining"] == 10
    canceled = notification(order, kind="subscription.canceled", status="canceled")
    canceled["data"]["id"] = "sub_lifecycle"
    assert deliver(paddle, canceled).status_code == 200
    assert not balance(client)["plus_active"]
    assert balance(client)["pack_remaining"] == 10
    assert client.get(f"/api/rooms/{room}").status_code == 200
    assert client.get("/api/me/history").status_code == 200
    with service.transaction(factory) as db:
        sub = db.get(BillingSubscription, "sub_lifecycle")
        sub.status, sub.period_end = "active", int(time.time()) - 1
    assert not balance(client)["plus_active"]
    assert balance(client)["pack_remaining"] == 10
