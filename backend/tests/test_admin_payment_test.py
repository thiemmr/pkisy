# ruff: noqa: F401, F811
"""Admin checkout security and fulfillment, entirely offline in both Creem modes."""

import json
import secrets
from dataclasses import replace
from datetime import UTC, datetime, timedelta

import httpx
import pytest
from app.analytics import financial
from app.migrations import migrate
from app.models import BillingLedger, BillingPurchase
from fastapi.testclient import TestClient
from sqlalchemy import select, text
from test_auth import setup
from test_creem_billing import creem, deliver, event, purchase


@pytest.fixture
def admin_creem(creem):
    _client, _factory, payments, calls, user = creem
    payments.identity.admin_user_ids = frozenset({user["id"]})
    payments.settings = replace(
        payments.settings, admin_test_product_id="prod_admintest"
    )
    original = payments.transport

    def transport(req):
        if req.url.path == "/v1/products/prod_admintest":
            calls.append(req)
            return httpx.Response(
                200,
                json={
                    "id": "prod_admintest",
                    "mode": payments.settings.mode,
                    "price": 0,
                    "currency": "USD",
                    "billing_type": "onetime",
                    "status": "active",
                },
            )
        return original.handle_request(req)

    payments.transport = httpx.MockTransport(transport)
    return creem


def checkout(ctx, token=None):
    return ctx[0].post(
        "/api/admin/payment-test/checkout",
        json={
            "request_token": token or secrets.token_urlsafe(32),
        },
    )


def test_admin_authorization_before_provider_call(admin_creem):
    client, _, payments, calls, user = admin_creem
    with TestClient(client.app) as anonymous:
        assert anonymous.get("/api/admin/payment-test").status_code == 401
        assert checkout((anonymous,)).status_code == 401
    payments.identity.admin_user_ids = frozenset()
    assert client.get("/api/admin/payment-test").status_code == 403
    assert checkout(admin_creem).status_code == 403
    assert calls == []
    payments.identity.admin_user_ids = frozenset({user["id"]})
    token = secrets.token_urlsafe(32)
    created = checkout(admin_creem, token)
    assert created.status_code == 200, created.text
    count = len(calls)
    payments.identity.admin_user_ids = frozenset()
    assert checkout(admin_creem, token).status_code == 403
    assert (
        client.get(
            "/api/billing/purchases/" + created.json()["purchase_id"]
        ).status_code
        == 403
    )
    assert len(calls) == count


def test_zero_checkout_signed_once_and_excluded_from_sales(admin_creem):
    client, factory, payments, calls, user = admin_creem
    token = secrets.token_urlsafe(32)
    result = checkout(admin_creem, token)
    assert result.status_code == 200, result.text
    oid = result.json()["purchase_id"]
    sent = json.loads(calls[-1].content)
    assert sent == {
        "product_id": "prod_admintest",
        "units": 1,
        "request_id": oid,
        "success_url": "https://www.piksy.party/admin/payment-test?purchase=" + oid,
        "metadata": {"purchase_id": oid, "user_id": user["id"]},
        "customer": {"email": user["email"]},
    }
    assert checkout(admin_creem, token).json()["purchase_id"] == oid
    assert sum(req.method == "POST" for req in calls) == 1
    assert client.get("/api/billing").json()["pack_remaining"] == 0
    with factory() as db:
        order = db.get(BillingPurchase, oid)
        assert order.is_admin_test
    payload = event(admin_creem, order)
    payload["object"]["order"].update(amount=0, amount_paid=0)
    assert deliver(admin_creem, payload, bad=True).status_code == 401
    # Configuration changes do not orphan a checkout already authorized by an admin.
    payments.settings = replace(payments.settings, admin_test_product_id="")
    payments.identity.admin_user_ids = frozenset()
    for duplicate in (False, True, False):
        if not duplicate:
            payload["id"] = "evt_" + secrets.token_hex(8)
        assert deliver(admin_creem, payload).status_code == 200
    assert client.get("/api/billing").json()["pack_remaining"] == 10
    with factory() as db:
        order = db.get(BillingPurchase, oid)
        assert order.status == "COMPLETED" and order.completed_at
        ledger = db.scalars(
            select(BillingLedger).where(BillingLedger.purchase_id == oid)
        ).all()
        assert len(ledger) == 1 and ledger[0].amount_minor == 0
        now = datetime.now(UTC)
        summary = financial(
            db,
            now - timedelta(days=1),
            now + timedelta(days=1),
            payments.settings.environment,
        )
        assert summary["pack_sales"] == 0 and summary["new_plus"] == 0
        assert summary["payment"] == {"amounts": [], "missing": 0}


@pytest.mark.parametrize(
    "field,value",
    [
        ("price", 1),
        ("price", False),
        ("price", "0"),
        ("currency", "EUR"),
        ("billing_type", "recurring"),
        ("status", "archived"),
        ("mode", "wrong"),
        ("id", "prod_other"),
        ("trial_period_days", 1),
        ("usage_prices", [{}]),
        ("pay_what_you_want", True),
    ],
)
def test_test_product_must_be_fixed_zero_usd(admin_creem, field, value):
    _, _, payments, calls, _ = admin_creem
    original = payments.transport

    def transport(req):
        response = original.handle_request(req)
        if req.url.path.startswith("/v1/products/"):
            return httpx.Response(200, json={**response.json(), field: value})
        return response

    payments.transport = httpx.MockTransport(transport)
    assert checkout(admin_creem).status_code == 503
    assert all(req.method == "GET" for req in calls)


@pytest.mark.parametrize(
    "change",
    [
        {"amount": 1},
        {"amount": None},
        {"amount": False},
        {"amount_paid": 1},
        {"amount_paid": None},
        {"currency": "EUR"},
        {"status": "pending"},
        {"product": "prod_pack"},
        {"customer": "cust_other"},
    ],
)
def test_nonzero_or_invalid_test_receipt_never_grants(admin_creem, change):
    result = checkout(admin_creem)
    with admin_creem[1]() as db:
        order = db.get(BillingPurchase, result.json()["purchase_id"])
    payload = event(admin_creem, order)
    payload["object"]["order"].update(
        amount=0, **{k: v for k, v in change.items() if k != "amount"}
    )
    payload["object"]["order"].update(change)
    assert deliver(admin_creem, payload).status_code == 400
    assert admin_creem[0].get("/api/billing").json()["pack_remaining"] == 0


def test_public_checkout_cannot_select_test_product_or_reuse_test_order(admin_creem):
    client, _, _, _, _ = admin_creem
    token = secrets.token_urlsafe(32)
    admin_order = checkout(admin_creem, token).json()
    assert "prod_admintest" not in client.get("/api/billing/config").text
    assert "prod_admintest" not in client.get("/api/billing/prices").text
    forged = client.post(
        "/api/billing/checkout",
        json={
            "kind": "pack",
            "price_id": "prod_admintest",
            "request_token": token,
            "is_admin_test": True,
        },
    )
    assert forged.status_code == 409
    regular, _, _ = purchase(admin_creem, token=token)
    assert regular.id != admin_order["purchase_id"] and not regular.is_admin_test
    assert regular.price_id == "prod_pack"
    assert (
        client.post(
            "/api/admin/payment-test/checkout",
            json={
                "request_token": token,
                "user_id": "another-user",
            },
        ).status_code
        == 422
    )


@pytest.mark.parametrize(
    "product", ["", "invalid", "prod_" + "x" * 100, "prod_pack", "prod_plus"]
)
def test_disabled_configuration_cannot_call_provider(admin_creem, product):
    client, _, payments, calls, _ = admin_creem
    payments.settings = replace(payments.settings, admin_test_product_id=product)
    assert not client.get("/api/admin/payment-test").json()["enabled"]
    assert checkout(admin_creem).status_code == 503
    assert calls == []


def test_admin_test_independent_of_paid_products(admin_creem):
    client, _, payments, _, _ = admin_creem
    payments.settings = replace(
        payments.settings, pack_product_id="", plus_product_id=""
    )
    assert not client.get("/api/billing/config").json()["checkout_enabled"]
    assert client.get("/api/admin/payment-test").json()["enabled"]
    assert checkout(admin_creem).status_code == 200


def test_upgrade_keeps_existing_orders_and_is_idempotent(creem):
    order, _, _ = purchase(creem)
    engine = creem[1].kw["bind"]
    with engine.begin() as db:
        db.execute(text("ALTER TABLE billing_purchases DROP COLUMN is_admin_test"))
    migrate(engine)
    migrate(engine)
    with creem[1]() as db:
        restored = db.get(BillingPurchase, order.id)
        assert restored.status == "READY" and not restored.is_admin_test
        assert restored.price_id == order.price_id


def test_database_default_is_false_for_non_orm_inserts(creem):
    with creem[1].kw["bind"].begin() as db:
        db.execute(
            text(
                "INSERT INTO billing_purchases (id, user_id, kind, price_id, status, created_at) "
                "VALUES ('raw-order', :uid, 'pack', 'prod_pack', 'READY', CURRENT_TIMESTAMP)"
            ),
            {"uid": creem[4]["id"]},
        )
    with creem[1]() as db:
        assert db.get(BillingPurchase, "raw-order").is_admin_test is False


def test_real_app_blocks_cross_site_admin_checkout(admin_creem, setup):
    _, _, payments, calls, _ = admin_creem
    client, _, _, _, app = setup
    app.include_router(payments.router())
    client.cookies.update(admin_creem[0].cookies)
    response = client.post(
        "/api/admin/payment-test/checkout",
        json={
            "request_token": secrets.token_urlsafe(32),
        },
        headers={"Origin": "https://attacker.invalid", "Sec-Fetch-Site": "cross-site"},
    )
    assert response.status_code == 403 and calls == []
