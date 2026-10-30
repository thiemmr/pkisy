# ruff: noqa: F811
"""Signed Creem fixtures; no real payments, email or AI requests."""

import hashlib
import hmac
import json
import secrets
import time
from dataclasses import replace
from datetime import UTC, datetime

import httpx
import pytest
from app.creem_billing import CreemBilling, CreemSettings, checkout_url
from app.migrations import migrate
from app.models import BillingPurchase
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import select, text
from test_auth import login, setup  # noqa: F401


@pytest.fixture(params=["test", "production"])
def creem(setup, request):
    _, factory, google, identity, _ = setup
    settings = CreemSettings(
        request.param,
        "creem_test_fixture" if request.param == "test" else "creem_livefixture",
        "fixture-webhook-secret",
        "prod_pack",
        "prod_plus",
        "https://www.piksy.party",
    )
    calls = []

    def transport(req):
        calls.append(req)
        assert req.url.host == (
            "test-api.creem.io" if request.param == "test" else "api.creem.io"
        )
        assert req.headers["x-api-key"] == settings.api_key
        if req.url.path == "/v1/checkouts" and req.method == "GET":
            with factory() as db:
                order = db.scalar(
                    select(BillingPurchase).where(
                        BillingPurchase.transaction_id == req.url.params["checkout_id"]
                    )
                )
            return httpx.Response(
                200,
                json={
                    "id": order.transaction_id,
                    "mode": settings.mode,
                    "product": order.price_id,
                    "status": "pending",
                },
            )
        if req.url.path.startswith("/v1/products/"):
            plus = req.url.path.endswith("prod_plus")
            return httpx.Response(
                200,
                json={
                    "id": "prod_plus" if plus else "prod_pack",
                    "mode": settings.mode,
                    "price": 999 if plus else 499,
                    "currency": "USD",
                    "billing_type": "recurring" if plus else "onetime",
                    "status": "active",
                    "billing_period": "every-month" if plus else None,
                },
            )
        if req.url.path.endswith("/cancel"):
            return httpx.Response(
                200,
                json={
                    "id": "sub_fixture",
                    "status": "scheduled_cancel",
                    "updated_at": datetime.now(UTC).isoformat(),
                },
            )
        data = json.loads(req.content)
        return httpx.Response(
            200,
            json={
                "id": "ch_" + str(len(calls)),
                "mode": settings.mode,
                "product": data["product_id"],
                "checkout_url": "https://www.creem.io/checkout/ch_fixture",
            },
        )

    payments = CreemBilling(factory, identity, settings, httpx.MockTransport(transport))
    app = FastAPI()
    app.include_router(identity.router())
    app.include_router(payments.router())
    with TestClient(app, follow_redirects=False) as client:
        user = login(client, google)
        yield client, factory, payments, calls, user


def purchase(ctx, kind="pack", token=None):
    client, factory, payments, _, _ = ctx
    token = token or secrets.token_urlsafe(32)
    result = client.post(
        "/api/billing/checkout",
        json={
            "kind": kind,
            "price_id": payments.settings.product(kind),
            "request_token": token,
        },
    )
    assert result.status_code == 200, result.text
    with factory() as db:
        order = db.get(BillingPurchase, result.json()["purchase_id"])
    return order, token, result.json()


def test_price_refresh_is_parallel_shared_and_cached(creem, monkeypatch):
    from concurrent.futures import ThreadPoolExecutor
    from threading import Barrier

    _, _, payments, calls, _ = creem
    original = payments.call
    both_products = Barrier(2)

    def synchronized(*args, **kwargs):
        both_products.wait(timeout=5)
        return original(*args, **kwargs)

    monkeypatch.setattr(payments, "call", synchronized)
    with ThreadPoolExecutor(max_workers=4) as pool:
        results = list(pool.map(lambda _: payments.prices(), range(4)))
    assert all(result == results[0] for result in results)
    assert len([r for r in calls if "/products/" in r.url.path]) == 2
    assert payments._prices_cache[0] > time.monotonic() + 240
    assert payments.prices() == results[0]
    payments._prices_cache = (0, None)
    assert payments.prices() == results[0]
    assert len([r for r in calls if "/products/" in r.url.path]) == 4


def event(ctx, order, kind="checkout.completed", status="active", millis=None):
    meta = {"purchase_id": order.id, "user_id": order.user_id}
    data = {
        "id": "sub_fixture",
        "mode": ctx[2].settings.mode,
        "status": status,
        "customer": {"id": "cust_fixture"},
        "product": {"id": order.price_id},
        "metadata": meta,
        "current_period_end_date": datetime.fromtimestamp(
            int(time.time()) + 3600, UTC
        ).isoformat(),
    }
    if kind == "checkout.completed":
        data.update(
            id=order.transaction_id,
            status="completed",
            request_id=order.id,
            units=1,
            order={
                "id": "ord_fixture",
                "status": "paid",
                "product": order.price_id,
                "customer": "cust_fixture",
                "amount": 499 if order.kind == "pack" else 999,
                "currency": "USD",
            },
        )
        if order.kind == "plus":
            data["subscription"] = {"id": "sub_fixture"}
    return {
        "id": "evt_" + secrets.token_hex(8),
        "eventType": kind,
        "created_at": millis if millis is not None else int(time.time() * 1000),
        "object": data,
    }


def deliver(ctx, payload, bad=False):
    body = json.dumps(payload).encode()
    sig = hmac.new(
        ctx[2].settings.webhook_secret.encode(), body, hashlib.sha256
    ).hexdigest()
    return ctx[0].post(
        "/api/billing/creem/webhook",
        content=body,
        headers={"creem-signature": "0" * 64 if bad else sig},
    )


def test_pack_paid_once_and_checkout_owned(creem):
    client, _factory, payments, calls, user = creem
    order, token, result = purchase(creem)
    assert result["provider"] == "creem" and result["checkout_url"].startswith(
        "https://www.creem.io/"
    )
    sent = json.loads(calls[-1].content)
    assert sent["product_id"] == "prod_pack" and sent["units"] == 1
    assert sent["metadata"] == {"purchase_id": order.id, "user_id": user["id"]}
    assert sent["request_id"] == order.id
    assert sent["success_url"] == "https://www.piksy.party/me?purchase=" + order.id
    purchase(creem, token=token)
    assert len(calls) == 3
    assert not client.get("/api/billing/purchases/" + order.id).json()["fulfilled"]
    paid = event(creem, order)
    assert deliver(creem, paid, bad=True).status_code == 401
    assert client.get("/api/billing").json()["pack_remaining"] == 0
    for payload in (paid, paid, event(creem, order)):
        assert deliver(creem, payload).status_code == 200
    assert client.get("/api/billing").json()["pack_remaining"] == 10
    assert client.get("/api/billing/purchases/" + order.id).json()["fulfilled"]
    assert purchase(creem, token=token)[2]["completed"]
    config = client.get("/api/billing/config")
    assert config.json()["provider"] == "creem"
    assert (
        payments.settings.api_key not in config.text
        and payments.settings.webhook_secret not in config.text
    )
    assert client.get("/api/billing/prices").json() == {
        "prices": {"prod_pack": "$4.99", "prod_plus": "$9.99"}
    }
    client.post("/api/auth/logout")
    assert client.get("/api/billing/purchases/" + order.id).status_code == 401


@pytest.mark.parametrize(
    "field", ["product", "owner", "mode", "quantity", "checkout", "customer", "unpaid"]
)
def test_mismatched_checkout_never_grants(creem, field):
    order, _, _ = purchase(creem)
    payload = event(creem, order)
    data = payload["object"]
    if field == "product":
        data["product"] = "prod_wrong"
    if field == "owner":
        data["metadata"]["user_id"] = "wrong"
    if field == "mode":
        data["mode"] = "prod" if data["mode"] == "test" else "test"
    if field == "quantity":
        data["units"] = 2
    if field == "checkout":
        data["id"] = "ch_other"
    if field == "customer":
        data["order"]["customer"] = "cust_wrong"
    if field == "unpaid":
        data["order"]["status"] = "pending"
    assert deliver(creem, payload).status_code == 400
    assert creem[0].get("/api/billing").json()["pack_remaining"] == 0


@pytest.mark.parametrize("paid_first", [True, False])
def test_plus_out_of_order_renewal_and_scheduled_cancel(creem, paid_first):
    client, _factory, _, calls, _ = creem
    order, _, _ = purchase(creem, "plus")
    now = int(time.time() * 1000) - 10000
    completed = event(creem, order, millis=now)
    paid = event(creem, order, "subscription.paid", millis=now + 1)
    messages = [paid, completed] if paid_first else [completed, paid]
    for message in messages:
        assert deliver(creem, message).status_code == 200
    assert client.get("/api/billing").json()["plus_active"]
    assert client.get("/api/billing/purchases/" + order.id).json()["fulfilled"]
    assert client.post("/api/billing/subscription/cancel").status_code == 200
    assert json.loads(calls[-1].content) == {"mode": "scheduled", "onExecute": "cancel"}
    assert client.get("/api/billing").json()["cancel_at_period_end"]
    assert client.get("/api/billing").json()["plus_active"]
    assert (
        deliver(
            creem, event(creem, order, "subscription.active", millis=now)
        ).status_code
        == 200
    )
    assert client.get("/api/billing").json()["cancel_at_period_end"]
    expired = event(
        creem,
        order,
        "subscription.expired",
        "expired",
        millis=int(time.time() * 1000) + 1,
    )
    assert deliver(creem, expired).status_code == 200
    assert not client.get("/api/billing").json()["plus_active"]
    assert deliver(creem, paid).status_code == 200
    assert not client.get("/api/billing").json()["plus_active"]


def test_active_is_not_payment_and_past_due_does_not_extend(creem):
    client, _factory, _, _, _ = creem
    order, _, _ = purchase(creem, "plus")
    now = int(time.time() * 1000)
    assert (
        deliver(
            creem, event(creem, order, "subscription.active", millis=now)
        ).status_code
        == 200
    )
    assert not client.get("/api/billing").json()["plus_active"]
    assert (
        deliver(
            creem, event(creem, order, "subscription.paid", millis=now + 1)
        ).status_code
        == 200
    )
    before = client.get("/api/billing").json()["plus_until"]
    overdue = event(creem, order, "subscription.past_due", "past_due", millis=now + 2)
    overdue["object"]["current_period_end_date"] = "2099-01-01T00:00:00Z"
    assert deliver(creem, overdue).status_code == 200
    assert client.get("/api/billing").json()["plus_until"] == before


def test_pending_plus_and_network_timeout_prevent_duplicates(creem):
    client, _, payments, calls, _ = creem
    original = payments.transport

    def timeout(req):
        if req.method == "POST":
            calls.append(req)
            raise httpx.ReadTimeout("ambiguous", request=req)
        return original.handle_request(req)

    payments.transport = httpx.MockTransport(timeout)
    body = {
        "kind": "plus",
        "price_id": "prod_plus",
        "request_token": secrets.token_urlsafe(32),
    }
    assert client.post("/api/billing/checkout", json=body).status_code == 503
    assert client.post("/api/billing/checkout", json=body).status_code == 409
    body["request_token"] = secrets.token_urlsafe(32)
    assert client.post("/api/billing/checkout", json=body).status_code == 409
    assert len(calls) == 2
    with creem[1]() as db:
        order = db.scalar(select(BillingPurchase))
    paid = event(creem, order)
    paid["object"]["id"] = "ch_timeout_recovered"
    assert deliver(creem, paid).status_code == 200


def test_catalog_mismatch_and_stale_product_rejected(creem):
    client, _, payments, calls, _ = creem
    body = {
        "kind": "pack",
        "price_id": "prod_other",
        "request_token": secrets.token_urlsafe(32),
    }
    assert client.post("/api/billing/checkout", json=body).status_code == 409
    assert not calls
    payments.transport = httpx.MockTransport(
        lambda req: httpx.Response(200, json={"id": "prod_pack", "price": 1})
    )
    body["price_id"] = "prod_pack"
    assert client.post("/api/billing/checkout", json=body).status_code == 503


def test_expired_checkout_can_be_replaced_but_completed_waits_for_webhook(creem):
    client, _, payments, calls, _ = creem
    order, token, _ = purchase(creem)
    original = payments.transport
    state = "completed"

    def transport(req):
        if req.method == "GET" and req.url.path == "/v1/checkouts":
            return httpx.Response(
                200,
                json={
                    "id": order.transaction_id,
                    "mode": payments.settings.mode,
                    "product": order.price_id,
                    "status": state,
                },
            )
        return original.handle_request(req)

    payments.transport = httpx.MockTransport(transport)
    assert purchase(creem, token=token)[2]["awaiting_confirmation"]
    assert not client.get("/api/billing/purchases/" + order.id).json()["fulfilled"]
    assert len(calls) == 2
    state = "expired"
    replacement, _, _ = purchase(creem, token=token)
    assert (
        replacement.id == order.id
        and replacement.transaction_id != order.transaction_id
    )
    assert len(calls) == 4


def test_subscription_without_metadata_retries_until_checkout_linked(creem):
    order, _, _ = purchase(creem, "plus")
    paid = event(creem, order, "subscription.paid")
    paid["object"].pop("metadata")
    assert deliver(creem, paid).status_code == 409
    assert deliver(creem, event(creem, order)).status_code == 200
    assert deliver(creem, paid).status_code == 200
    assert creem[0].get("/api/billing").json()["plus_active"]


def test_webhook_malformed_body_and_oversize_rejected(creem):
    client, _, payments, _, _ = creem
    for body in [b"[]", b"{}", b"not-json"]:
        sig = hmac.new(
            payments.settings.webhook_secret.encode(), body, hashlib.sha256
        ).hexdigest()
        assert (
            client.post(
                "/api/billing/creem/webhook",
                content=body,
                headers={"creem-signature": sig},
            ).status_code
            == 400
        )
    assert (
        client.post("/api/billing/creem/webhook", content=b"x" * 262145).status_code
        == 413
    )


@pytest.mark.parametrize(
    "field,value",
    [
        ("environment", "typo"),
        ("api_key", ""),
        ("webhook_secret", ""),
        ("site_url", "https://user:password@example.com"),
        ("site_url", "http://www.piksy.party"),
        ("pack_product_id", "pri_wrong_provider"),
        ("plus_product_id", "prod_pack"),
    ],
)
def test_invalid_configuration_disables_only_payments(field, value):
    good = CreemSettings(
        "production",
        "creem_fixture",
        "whsecret",
        "prod_pack",
        "prod_plus",
        "https://www.piksy.party",
    )
    assert good.configured
    assert not replace(good, **{field: value}).configured


def test_unconfigured_creem_keeps_app_available(creem):
    client, _, payments, _, _ = creem
    payments.settings = replace(payments.settings, pack_product_id="not-a-product")
    assert not client.get("/api/billing/config").json()["checkout_enabled"]
    assert client.get("/api/billing").status_code == 200
    body = {
        "kind": "pack",
        "price_id": "not-a-product",
        "request_token": secrets.token_urlsafe(32),
    }
    assert client.post("/api/billing/checkout", json=body).status_code == 503


@pytest.mark.parametrize(
    "url",
    [
        "javascript:alert(1)",
        "https://creem.io.evil.test/x",
        "https://user@creem.io/x",
        "http://creem.io/x",
        "https://creem.io:444/x",
    ],
)
def test_checkout_url_allowlist(url):
    with pytest.raises(ValueError):
        checkout_url(url)


def test_migration_adds_provider_without_losing_orders(creem):
    _, factory, _, _, _ = creem
    order, _, _ = purchase(creem)
    engine = factory.kw["bind"]
    with engine.begin() as conn:
        conn.execute(text("ALTER TABLE billing_purchases DROP COLUMN provider"))
        conn.execute(text("ALTER TABLE billing_purchases DROP COLUMN checkout_url"))
        conn.execute(text("ALTER TABLE billing_subscriptions DROP COLUMN provider"))
        conn.execute(text("ALTER TABLE billing_subscriptions DROP COLUMN customer_id"))
    migrate(engine)
    migrate(engine)
    with factory() as db:
        restored = db.get(BillingPurchase, order.id)
        assert restored.user_id == order.user_id
        assert (
            restored.provider == "paddle"
        )  # All pre-migration records are legacy Paddle.


def test_main_selects_creem_without_reading_invalid_paddle_settings(setup, monkeypatch):
    from app import main

    monkeypatch.setenv("BILLING_PROVIDER", "creem")
    monkeypatch.setenv("CREEM_ENV", "production")
    monkeypatch.setenv("CREEM_GAME_PACK_PRODUCT_ID", "bad")
    monkeypatch.setenv("PADDLE_ENV", "invalid")
    _, factory, _, identity, _ = setup
    app = main.create_app(factory.kw["bind"], factory, identity=identity)
    with TestClient(app) as client:
        assert client.get("/api/health").status_code == 200
        assert client.get("/api/billing/config").json()["provider"] == "creem"
        assert not client.get("/api/billing/config").json()["checkout_enabled"]
