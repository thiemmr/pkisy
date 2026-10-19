"""Operational metrics use DB records and verified payment facts, never redirects."""

# ruff: noqa: F401, F811
from contextlib import closing
from datetime import UTC, datetime, timedelta

from app import analytics, service
from app.analytics import snapshot
from app.migrations import migrate
from app.models import (
    AnalyticsDaily,
    AnalyticsState,
    BillingGiftMembership,
    BillingLedger,
    BillingPurchase,
    BillingSubscription,
    Game,
    User,
)
from fastapi import HTTPException
from fastapi.testclient import TestClient
from sqlalchemy import func, select
from test_admin import accounts
from test_auth import setup
from test_billing import (
    deliver as paddle_deliver,
)
from test_billing import (
    notification,
    paddle,
)
from test_billing import (
    purchase as paddle_purchase,
)
from test_creem_billing import (
    creem,
    event,
)
from test_creem_billing import (
    deliver as creem_deliver,
)
from test_creem_billing import (
    purchase as creem_purchase,
)


def test_permissions_and_query_validation(accounts):
    admin, member, _, _, _, app = accounts
    with closing(TestClient(app)) as guest:
        assert guest.get("/api/admin/analytics").status_code == 401
    assert member.get("/api/admin/analytics").status_code == 403
    result = admin.get("/api/admin/analytics?days=7&environment=production")
    assert result.status_code == 200, result.text
    assert len(result.json()["series"]) == 7
    assert result.headers["cache-control"] == "no-store"
    assert "@example.com" not in result.text
    for query in ("days=8", "days=0", "days=1000", "environment=invalid"):
        assert admin.get("/api/admin/analytics?" + query).status_code == 422


def test_beijing_boundaries_unique_plus_and_daily_cache(accounts, monkeypatch):
    _, _, uid, factory, _, _ = accounts
    current = datetime(2026, 10, 19, 1, tzinfo=UTC)
    midnight = datetime(2026, 10, 18, 16, tzinfo=UTC)
    with service.transaction(factory) as db:
        for user in db.scalars(select(User)):
            user.created_at = midnight - timedelta(seconds=1)
        db.add_all(
            [
                User(nickname="New", created_at=midnight),
                User(nickname="Later", created_at=current + timedelta(seconds=1)),
            ]
        )
        db.add_all(
            [
                Game(
                    title="Old",
                    game_mode="most_likely",
                    created_at=midnight - timedelta(seconds=1),
                ),
                Game(title="New", game_mode="knows_me", created_at=midnight),
                Game(
                    title="Future",
                    game_mode="role_test",
                    created_at=current + timedelta(seconds=1),
                ),
            ]
        )
        db.add(
            BillingGiftMembership(
                user_id=uid, expires_at=int(current.timestamp()) + 100
            )
        )
        db.add(
            BillingSubscription(
                id="sub_live",
                user_id=uid,
                status="active",
                period_end=int(current.timestamp()) + 200,
                last_event_at=current,
            )
        )
        db.add(
            BillingSubscription(
                id="sub_expired",
                user_id=uid,
                status="active",
                period_end=1,
                last_event_at=current,
            )
        )
    with service.transaction(factory) as db:
        data = snapshot(db, 7, "production", current)
        assert data["total_users"] == 3
        assert data["today"]["users"] == 1
        assert data["today"]["games"] == 1
        assert data["today"]["modes"] == {
            "most_likely": 0,
            "knows_me": 1,
            "role_test": 0,
        }
        assert data["series"][-2]["games"] == 1
        assert data["active_plus"] == 1
    original = analytics.traffic

    def only_today(db, day, end):
        assert day.isoformat() == "2026-10-19"
        return original(db, day, end)

    monkeypatch.setattr(analytics, "traffic", only_today)
    with service.transaction(factory) as db:
        db.add(User(nickname="Fresh", created_at=midnight + timedelta(minutes=5)))
    with service.transaction(factory) as db:
        assert snapshot(db, 7, "production", current)["today"]["users"] == 2
        assert db.scalar(select(func.count()).select_from(AnalyticsDaily)) == 6


def test_migration_keeps_legacy_money_unknown(accounts):
    _, _, uid, factory, _, _ = accounts
    with service.transaction(factory) as db:
        db.add(
            BillingPurchase(
                id="legacy",
                user_id=uid,
                kind="pack",
                price_id="old",
                status="COMPLETED",
            )
        )
        started = db.get(AnalyticsState, "financial_capture").started_at
    migrate(factory.kw["bind"])
    migrate(factory.kw["bind"])
    with service.transaction(factory) as db:
        result = snapshot(db, 30, "production")
        assert result["coverage"]["legacy_orders"] == 1
        assert result["financial"]["payment"]["amounts"] == []
        assert db.get(AnalyticsState, "financial_capture").started_at == started
        assert db.get(BillingPurchase, "legacy").completed_at is None


def test_paddle_signed_amounts_refunds_renewals_and_environment(paddle):
    client, factory, _, payments, _ = paddle
    order, _, _ = paddle_purchase(paddle, "plus")
    before = notification(order)
    before["data"].update(
        currency_code="USD", details={"totals": {"grand_total": "1099"}}
    )
    assert paddle_deliver(paddle, before, bad=True).status_code == 401
    client.get("/me?purchase=" + order.id)
    with factory() as db:
        assert db.scalar(select(func.count()).select_from(BillingLedger)) == 0
    # The initial payment is yesterday; today's renewal must not count as new Plus.
    yesterday = datetime.now(UTC) - timedelta(days=2)
    before["occurred_at"] = yesterday.isoformat()
    assert paddle_deliver(paddle, before).status_code == 200
    renewal = notification(order)
    renewal["data"].update(
        id="txn_renewal",
        currency_code="JPY",
        details={"totals": {"grand_total": "1500"}},
    )
    assert paddle_deliver(paddle, renewal).status_code == 200
    renewal["event_id"] = "evt_another_delivery"
    assert paddle_deliver(paddle, renewal).status_code == 200
    refund = {
        "event_id": "evt_refund",
        "event_type": "adjustment.updated",
        "occurred_at": datetime.now(UTC).isoformat(),
        "data": {
            "id": "adj_refund",
            "transaction_id": "txn_renewal",
            "action": "refund",
            "status": "pending_approval",
            "currency_code": "JPY",
            "totals": {"total": "500"},
        },
    }
    assert paddle_deliver(paddle, refund).status_code == 200
    refund["event_id"] = "evt_approved"
    refund["data"]["status"] = "approved"
    assert paddle_deliver(paddle, refund).status_code == 200
    refund["event_id"] = "evt_duplicate_refund"
    assert paddle_deliver(paddle, refund).status_code == 200
    env = "production" if payments.settings.environment == "production" else "test"
    with service.transaction(factory) as db:
        data = snapshot(db, 7, env)
        assert data["financial"]["new_plus"] == 1
        assert data["today_financial"]["new_plus"] == 0
        assert data["today_financial"]["payment"]["amounts"] == [
            {"currency": "JPY", "minor": 1500}
        ]
        assert data["financial"]["refund"]["amounts"] == [
            {"currency": "JPY", "minor": 500}
        ]
        assert db.scalar(select(func.count()).select_from(BillingLedger)) == 3
        other = snapshot(db, 7, "test" if env == "production" else "production")
        assert other["financial"]["payment"]["amounts"] == []
        assert other["financial"]["new_plus"] == 0


def test_creem_partial_refunds_before_payment_and_unknown_renewal(creem, monkeypatch):
    _, factory, payments, _, _ = creem
    order, _, _ = creem_purchase(creem, "plus")
    completed = event(creem, order)
    assert creem_deliver(creem, completed).status_code == 200
    paid = event(creem, order, "subscription.paid")
    paid["object"].update(
        last_transaction_id="tran_initial",
        last_transaction={"amount_paid": 1199, "currency": "USD"},
    )
    refund = {
        "id": "evt_refund",
        "eventType": "refund.created",
        "created_at": paid["created_at"],
        "object": {
            "id": "ref_part",
            "status": "succeeded",
            "transaction": {"id": "tran_initial"},
            "refund_amount": 250,
            "refund_currency": "USD",
        },
    }
    assert creem_deliver(creem, refund, bad=True).status_code == 401
    assert creem_deliver(creem, refund).status_code == 200
    assert creem_deliver(creem, paid).status_code == 200
    assert creem_deliver(creem, paid).status_code == 200
    paid["id"] = "evt_repeat"
    assert creem_deliver(creem, paid).status_code == 200
    renewal = event(creem, order, "subscription.paid")
    renewal["object"]["last_transaction_id"] = "tran_missing_amount"

    def unavailable(*args, **kwargs):
        raise HTTPException(503, "Unavailable")

    monkeypatch.setattr(payments, "call", unavailable)
    assert creem_deliver(creem, renewal).status_code == 200
    env = "production" if payments.settings.environment == "production" else "test"
    with service.transaction(factory) as db:
        data = snapshot(db, 7, env)
        assert data["financial"]["payment"] == {
            "amounts": [{"currency": "USD", "minor": 1199}],
            "missing": 1,
        }
        assert data["financial"]["refund"]["amounts"] == [
            {"currency": "USD", "minor": 250}
        ]
        assert data["financial"]["unmatched_refunds"] == 0
        assert data["financial"]["new_plus"] == 1
        assert db.scalar(select(func.count()).select_from(BillingLedger)) == 3


def test_creem_enriches_actual_paid_total_and_never_list_price(creem, monkeypatch):
    client, factory, payments, _, _ = creem
    order, _, _ = creem_purchase(creem)
    completed = event(creem, order)
    completed["object"]["order"]["transaction"] = "tran_pack"
    # The ordinary order amount is the tax-exclusive subtotal, not cash received.
    completed["object"]["order"]["amount"] = 499
    transaction = {
        "id": "tran_pack",
        "mode": payments.settings.mode,
        "status": "paid",
        "amount_paid": 599,
        "currency": "USD",
        "customer": "cust_wrong",
        "order": "ord_fixture",
    }

    def retrieve(method, path, **kwargs):
        assert method == "GET" and path == "/transactions"
        assert kwargs["params"] == {"transaction_id": "tran_pack"}
        return transaction

    monkeypatch.setattr(payments, "call", retrieve)
    assert creem_deliver(creem, completed).status_code == 200
    with factory() as db:
        assert db.scalar(select(BillingLedger)).amount_minor is None
    transaction["customer"] = "cust_fixture"
    assert creem_deliver(creem, completed).status_code == 200
    with factory() as db:
        assert db.scalar(select(func.count()).select_from(BillingLedger)) == 1
        assert db.scalar(select(BillingLedger)).amount_minor == 599
    assert client.get("/api/billing").json()["pack_remaining"] == 10


def test_creem_richer_pack_retry_does_not_duplicate_money(creem):
    _, factory, _, _, _ = creem
    order, _, _ = creem_purchase(creem)
    completed = event(creem, order)
    completed["object"]["order"]["amount_paid"] = 599
    assert creem_deliver(creem, completed).status_code == 200
    completed["id"] = "evt_richer_pack"
    completed["object"]["order"]["transaction"] = "tran_newly_supplied"
    assert creem_deliver(creem, completed).status_code == 200
    with factory() as db:
        assert db.scalar(select(func.count()).select_from(BillingLedger)) == 1
        assert db.scalar(select(func.sum(BillingLedger.amount_minor))) == 599
