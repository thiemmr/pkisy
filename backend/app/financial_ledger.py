"""Called only inside verified webhook transactions, after ownership validation."""

import re
from datetime import UTC, datetime, timedelta, timezone

from sqlalchemy import or_, select

from .games import lock_token
from .models import BillingLedger, BillingPurchase, as_utc
from .service import token_hash

REPORT_TZ = timezone(timedelta(hours=8))


def object_id(value):
    return value.get("id") if isinstance(value, dict) else value


def money(amount, currency):
    # Missing amounts stay unknown. Never substitute product price or zero.
    if isinstance(amount, str) and re.fullmatch(r"[0-9]{1,15}", amount):
        amount = int(amount)
    if type(amount) is not int or not 0 <= amount <= 10**15:
        return None, None
    if not isinstance(currency, str) or not re.fullmatch(r"[A-Z]{3}", currency):
        return None, None
    return amount, currency


def record(
    db,
    *,
    provider,
    environment,
    kind,
    reference,
    occurred,
    order=None,
    amount=None,
    currency=None,
    payment_reference=None,
):
    if not isinstance(reference, str) or not 0 < len(reference) <= 128:
        return
    environment = "production" if environment == "production" else "test"
    key = token_hash(f"ledger:{provider}:{environment}:{kind}:{reference}")
    lock_token(db, "ledger:" + key)
    amount, currency = money(amount, currency)
    item = db.get(BillingLedger, key)
    if item:
        # A richer retry may fill a previously missing amount, never duplicate it.
        if item.amount_minor is None and amount is not None:
            item.amount_minor, item.currency = amount, currency
        if item.purchase_id is None and order:
            item.purchase_id = order.id
        if payment_reference:
            item.payment_reference = payment_reference
        occurred = min(as_utc(item.occurred_at), as_utc(occurred))
        item.occurred_at = occurred
    else:
        item = BillingLedger(
            id=key,
            provider=provider,
            environment=environment,
            kind=kind,
            reference=reference,
            payment_reference=payment_reference,
            purchase_id=order.id if order else None,
            amount_minor=amount,
            currency=currency,
            occurred_at=occurred,
        )
        db.add(item)
    if kind == "payment" and order:
        # Refunds may precede the transaction notification.
        for refund in db.scalars(
            select(BillingLedger).where(
                BillingLedger.provider == provider,
                BillingLedger.environment == environment,
                BillingLedger.kind == "refund",
                BillingLedger.payment_reference.in_(
                    [value for value in (reference, payment_reference) if value]
                ),
                BillingLedger.purchase_id.is_(None),
            )
        ):
            refund.purchase_id = order.id
    db.flush()


def initial_payment(order, occurred, environment):
    if order.completed_at is None or occurred < as_utc(order.completed_at):
        order.completed_at = occurred
        order.completed_environment = (
            "production" if environment == "production" else "test"
        )


def capture_paddle(db, event, settings):
    data, kind = event["data"], event["event_type"]
    occurred = datetime.fromisoformat(event["occurred_at"])
    if kind in {"adjustment.created", "adjustment.updated"}:
        if data.get("action") != "refund" or data.get("status") != "approved":
            return
        ref = data.get("transaction_id")
        order = db.scalar(
            select(BillingPurchase).where(
                BillingPurchase.provider == "paddle",
                BillingPurchase.transaction_id == ref,
            )
        )
        payment = db.scalar(
            select(BillingLedger).where(
                BillingLedger.provider == "paddle",
                BillingLedger.kind == "payment",
                or_(
                    BillingLedger.reference == ref,
                    BillingLedger.payment_reference == ref,
                ),
                BillingLedger.environment
                == ("production" if settings.environment == "production" else "test"),
            )
        )
        if not order and payment:
            order = db.get(BillingPurchase, payment.purchase_id)
        record(
            db,
            provider="paddle",
            environment=settings.environment,
            kind="refund",
            reference=data.get("id"),
            payment_reference=ref,
            order=order,
            occurred=occurred,
            amount=(data.get("totals") or {}).get("total"),
            currency=data.get("currency_code"),
        )
        return
    if kind != "transaction.completed" or data.get("status") != "completed":
        return
    meta = data.get("custom_data") or {}
    order = (
        db.get(BillingPurchase, meta.get("purchase_id"))
        if meta.get("purchase_id")
        else None
    )
    if not order or order.provider != "paddle":
        return
    if order.transaction_id == data.get("id"):
        initial_payment(order, occurred, settings.environment)
    record(
        db,
        provider="paddle",
        environment=settings.environment,
        kind="payment",
        reference=data.get("id"),
        order=order,
        occurred=occurred,
        amount=((data.get("details") or {}).get("totals") or {}).get("grand_total"),
        currency=data.get("currency_code"),
    )


def capture_creem(db, event, settings):
    data, kind = event["object"], event["eventType"]
    occurred = datetime.fromtimestamp(event["created_at"] / 1000, UTC)
    if kind == "refund.created":
        if (
            data.get("mode") not in {None, settings.mode}
            or data.get("status") != "succeeded"
        ):
            return
        transaction = data.get("transaction") or {}
        ref = object_id(transaction)
        payment = db.scalar(
            select(BillingLedger).where(
                BillingLedger.provider == "creem",
                BillingLedger.kind == "payment",
                or_(
                    BillingLedger.reference == ref,
                    BillingLedger.payment_reference == ref,
                ),
                BillingLedger.environment
                == ("production" if settings.environment == "production" else "test"),
            )
        )
        order = db.get(BillingPurchase, payment.purchase_id) if payment else None
        if not order:
            sid = object_id(data.get("subscription"))
            if sid:
                order = db.scalar(
                    select(BillingPurchase).where(
                        BillingPurchase.provider == "creem",
                        BillingPurchase.subscription_id == sid,
                    )
                )
        record(
            db,
            provider="creem",
            environment=settings.environment,
            kind="refund",
            reference=data.get("id"),
            payment_reference=ref,
            order=order,
            occurred=occurred,
            amount=data.get("refund_amount"),
            currency=data.get("refund_currency"),
        )
        return
    if kind not in {"checkout.completed", "subscription.paid"}:
        return
    meta = data.get("metadata") or {}
    oid = meta.get("purchase_id") or data.get("request_id")
    order = db.get(BillingPurchase, oid) if oid else None
    if not order and kind == "subscription.paid":
        order = db.scalar(
            select(BillingPurchase).where(
                BillingPurchase.subscription_id == data.get("id")
            )
        )
    if not order or order.provider != "creem" or order.status != "COMPLETED":
        return
    if kind == "checkout.completed":
        initial_payment(order, occurred, settings.environment)
        receipt = data.get("order") or {}
        transaction_id = object_id(receipt.get("transaction"))
        if order.kind == "plus" and not transaction_id:
            # Without a shared transaction ID, wait for subscription.paid to
            # avoid counting checkout and the first subscription charge twice.
            return
        # One-time packs use a stable order key even if an older notification
        # omits the transaction ID and a richer retry later supplies it.
        reference = f"pack:{order.id}" if order.kind == "pack" else transaction_id
        payment_reference = transaction_id or receipt.get("id")
        amount, currency = receipt.get("amount_paid"), receipt.get("currency")
        if order.is_admin_test:
            # fulfill() verified the signed zero-amount USD receipt before capture.
            amount, currency = 0, "USD"
    else:
        payment_reference = None
        receipt = data.get("last_transaction") or {}
        reference = data.get("last_transaction_id") or object_id(receipt)
        reference = reference or f"{data['id']}:{data['current_period_end_date']}"
        amount, currency = receipt.get("amount_paid"), receipt.get("currency")
        if data.get("last_transaction_date"):
            occurred = datetime.fromisoformat(data["last_transaction_date"])
    record(
        db,
        provider="creem",
        environment=settings.environment,
        kind="payment",
        reference=reference,
        payment_reference=payment_reference,
        order=order,
        occurred=occurred,
        amount=amount,
        currency=currency,
    )
