# ruff: noqa: F401, F811
"""Recover abandoned Plus checkouts by account, without a second subscription."""

import secrets
import time
from concurrent.futures import ThreadPoolExecutor

import httpx
import pytest
from app import service
from app.models import AuthSession, BillingPurchase, User
from fastapi.testclient import TestClient
from sqlalchemy import select
from test_auth import setup
from test_creem_billing import creem, deliver, event, purchase


def request_plus(client, token=None):
    return client.post(
        "/api/billing/checkout",
        json={
            "kind": "plus",
            "price_id": "prod_plus",
            "request_token": token or secrets.token_urlsafe(32),
        },
    )


def test_new_browser_token_recovers_same_checkout(creem):
    client, factory, _, calls, _ = creem
    order, old_token, original = purchase(creem, "plus")
    with TestClient(client.app) as other_browser:
        other_browser.cookies.update(client.cookies)
        response = request_plus(other_browser)
    assert response.status_code == 200, response.text
    assert response.json()["purchase_id"] == order.id
    assert response.json()["checkout_url"] == original["checkout_url"]
    assert purchase(creem, "plus", token=old_token)[0].id == order.id
    assert sum(req.method == "POST" for req in calls) == 1
    with factory() as db:
        assert len(db.scalars(select(BillingPurchase)).all()) == 1


def test_expired_checkout_replaced_and_old_token_finds_replacement(creem):
    _, factory, payments, calls, _ = creem
    order, old_token, _ = purchase(creem, "plus")
    original = payments.transport

    def expired(req):
        response = original.handle_request(req)
        if req.method == "GET" and req.url.path == "/v1/checkouts":
            return httpx.Response(200, json={**response.json(), "status": "expired"})
        return response

    payments.transport = httpx.MockTransport(expired)
    replacement, _, _ = purchase(creem, "plus")
    assert replacement.id != order.id
    with factory() as db:
        assert db.get(BillingPurchase, order.id).status == "FAILED"
    payments.transport = original
    assert purchase(creem, "plus", token=old_token)[0].id == replacement.id
    assert sum(req.method == "POST" for req in calls) == 2


def test_completed_checkout_waits_for_webhooks_on_new_token(creem):
    client, _, payments, calls, _ = creem
    order, _, _ = purchase(creem, "plus")
    original = payments.transport

    def completed(req):
        response = original.handle_request(req)
        if req.method == "GET" and req.url.path == "/v1/checkouts":
            return httpx.Response(200, json={**response.json(), "status": "completed"})
        return response

    payments.transport = httpx.MockTransport(completed)
    response = request_plus(client)
    assert response.status_code == 200
    assert response.json()["purchase_id"] == order.id
    assert response.json()["awaiting_confirmation"]
    assert not client.get("/api/billing").json()["plus_active"]
    # Checkout is signed as completed, but subscription.paid has not arrived.
    assert deliver(creem, event(creem, order)).status_code == 200
    response = request_plus(client)
    assert response.status_code == 200
    assert response.json()["purchase_id"] == order.id and response.json()["completed"]
    assert not client.get("/api/billing/purchases/" + order.id).json()["fulfilled"]
    # subscription.active is not proof of payment and may precede subscription.paid.
    assert deliver(creem, event(creem, order, "subscription.active")).status_code == 200
    response = request_plus(client)
    assert response.status_code == 200
    assert response.json()["purchase_id"] == order.id
    assert sum(req.method == "POST" for req in calls) == 1
    assert deliver(creem, event(creem, order, "subscription.paid")).status_code == 200
    assert client.get("/api/billing").json()["plus_active"]
    assert request_plus(client).status_code == 409
    assert sum(req.method == "POST" for req in calls) == 1


def test_active_subscription_blocks_old_unpaid_checkout(creem):
    client, _, _, calls, _ = creem
    order, token, _ = purchase(creem, "plus")
    # subscription.paid may arrive before checkout.completed.
    assert deliver(creem, event(creem, order, "subscription.paid")).status_code == 200
    assert request_plus(client).status_code == 409
    count = len(calls)
    # Retrying the completed token still returns its receipt without another checkout.
    assert request_plus(client, token).json()["completed"]
    assert len(calls) == count


@pytest.mark.parametrize("status", [500, 404])
def test_provider_lookup_failure_never_creates_second_checkout(creem, status):
    client, factory, payments, calls, _ = creem
    order, _, _ = purchase(creem, "plus")
    original = payments.transport

    def failing(req):
        if req.method == "GET" and req.url.path == "/v1/checkouts":
            return httpx.Response(status, json={"error": "unavailable"})
        return original.handle_request(req)

    payments.transport = httpx.MockTransport(failing)
    assert request_plus(client).status_code == 502
    with factory() as db:
        assert db.get(BillingPurchase, order.id).status == "READY"
        assert len(db.scalars(select(BillingPurchase)).all()) == 1
    payments.transport = original
    assert request_plus(client).json()["purchase_id"] == order.id
    assert sum(req.method == "POST" for req in calls) == 1


def test_other_account_cannot_recover_or_read_checkout(creem):
    client, factory, _, _, _ = creem
    first, _, _ = purchase(creem, "plus")
    token = secrets.token_urlsafe(32)
    with service.transaction(factory) as db:
        user = User(nickname="Other", email="other@example.test")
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
    with TestClient(client.app) as other:
        other.cookies.set("sg_session", token)
        assert other.get("/api/billing/purchases/" + first.id).status_code == 404
        response = request_plus(other)
        assert response.status_code == 200, response.text
        assert response.json()["purchase_id"] != first.id
        with factory() as db:
            assert (
                db.get(BillingPurchase, response.json()["purchase_id"]).user_id == uid
            )


def test_parallel_new_tokens_recover_only_one_existing_checkout(creem):
    client, factory, _, calls, _ = creem
    order, _, _ = purchase(creem, "plus")

    def retry(_):
        with TestClient(client.app) as browser:
            browser.cookies.update(client.cookies)
            return request_plus(browser)

    with ThreadPoolExecutor(max_workers=3) as pool:
        responses = list(pool.map(retry, range(3)))
    assert all(
        r.status_code == 200 and r.json()["purchase_id"] == order.id for r in responses
    )
    assert sum(req.method == "POST" for req in calls) == 1
    with factory() as db:
        assert len(db.scalars(select(BillingPurchase)).all()) == 1


def test_other_provider_pending_order_is_not_sent_to_creem(creem):
    client, factory, _, calls, _ = creem
    order, _, _ = purchase(creem, "plus")
    with service.transaction(factory) as db:
        db.get(BillingPurchase, order.id).provider = "paddle"
    count = len(calls)
    assert request_plus(client).status_code == 409
    assert len(calls) == count
