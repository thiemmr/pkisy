"""Creem hosted checkout. Only signed payment events grant entitlements."""

import hashlib
import hmac
import json
import logging
import os
import re
import time
from dataclasses import dataclass
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime
from threading import Lock
from urllib.parse import urlsplit

import httpx
from fastapi import APIRouter, HTTPException, Request, Response
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import or_, select
from starlette.concurrency import run_in_threadpool

from . import billing, service
from .games import lock_token
from .models import (
    BillingEvent,
    BillingLedger,
    BillingPurchase,
    BillingSubscription,
    User,
)
from .paddle_billing import CheckoutInput, timestamp


class AdminTestInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    request_token: str = Field(
        min_length=32, max_length=128, pattern=r"^[A-Za-z0-9_-]+$"
    )


def object_id(value):
    return value.get("id") if isinstance(value, dict) else value


def external_id(value):
    if not isinstance(value, str) or not re.fullmatch(r"[A-Za-z0-9_-]{1,64}", value):
        raise ValueError("Invalid external ID")
    return value


def checkout_url(value):
    if not isinstance(value, str) or len(value) > 2048:
        raise ValueError("Invalid checkout URL")
    url = urlsplit(value)
    if (
        url.scheme != "https"
        or url.username
        or url.password
        or url.port not in {None, 443}
        or url.hostname
        not in {
            "creem.io",
            "www.creem.io",
            "checkout.creem.io",
            "test-checkout.creem.io",
        }
    ):
        raise ValueError("Invalid checkout URL")
    return value


@dataclass(frozen=True)
class CreemSettings:
    environment: str = ""
    api_key: str = ""
    webhook_secret: str = ""
    pack_product_id: str = ""
    plus_product_id: str = ""
    site_url: str = ""
    admin_test_product_id: str = ""

    @classmethod
    def from_env(cls):
        environment = os.getenv("CREEM_ENV", "").strip().lower()
        environment = {"live": "production", "sandbox": "test"}.get(
            environment, environment
        )
        settings = cls(
            environment,
            *(
                os.getenv(name, "").strip()
                for name in (
                    "CREEM_API_KEY",
                    "CREEM_WEBHOOK_SECRET",
                    "CREEM_GAME_PACK_PRODUCT_ID",
                    "CREEM_PLUS_MONTHLY_PRODUCT_ID",
                    "PUBLIC_SITE_URL",
                    "CREEM_ADMIN_TEST_PRODUCT_ID",
                )
            ),
        )
        if not settings.configured:
            # Never include values: payment misconfiguration must not take down login/gameplay.
            logging.getLogger(__name__).warning(
                "Creem checkout disabled: check CREEM_* and PUBLIC_SITE_URL settings"
            )
        return settings

    @property
    def credentials_configured(self):
        try:
            url = urlsplit(self.site_url)
            valid_site = (
                (
                    url.scheme == "https"
                    or (
                        self.environment == "test"
                        and url.scheme == "http"
                        and url.hostname in {"localhost", "127.0.0.1"}
                    )
                )
                and bool(url.hostname)
                and not (
                    url.username
                    or url.password
                    or url.query
                    or url.fragment
                    or url.path.strip("/")
                )
            )
            return bool(
                self.environment in {"test", "production"}
                and self.api_key.startswith("creem_")
                and self.api_key.startswith("creem_test_")
                == (self.environment == "test")
                and self.webhook_secret
                and valid_site
            )
        except ValueError:
            return False

    @property
    def configured(self):
        return bool(
            self.credentials_configured
            and all(
                re.fullmatch(r"prod_[A-Za-z0-9]{1,59}", p)
                for p in (self.pack_product_id, self.plus_product_id)
            )
            and self.pack_product_id != self.plus_product_id
        )

    @property
    def admin_test_configured(self):
        return bool(
            self.credentials_configured
            and re.fullmatch(r"prod_[A-Za-z0-9]{1,59}", self.admin_test_product_id)
            and self.admin_test_product_id
            not in (self.pack_product_id, self.plus_product_id)
        )

    @property
    def base_url(self):
        return (
            "https://test-api.creem.io/v1"
            if self.environment == "test"
            else "https://api.creem.io/v1"
        )

    @property
    def mode(self):
        return "test" if self.environment == "test" else "prod"

    def product(self, kind):
        return self.pack_product_id if kind == "pack" else self.plus_product_id


class CreemBilling:
    def __init__(self, factory, identity, settings=None, transport=None):
        self.factory, self.identity = factory, identity
        self.settings = settings if settings is not None else CreemSettings.from_env()
        self.transport = transport
        self._prices_lock = Lock()
        self._prices_cache = (0, None)

    def call(self, method, path, body=None, params=None):
        if not self.settings.credentials_configured:
            raise HTTPException(503, "购买暂未开放，请稍后再来。")
        try:
            with httpx.Client(transport=self.transport, timeout=20) as client:
                response = client.request(
                    method,
                    self.settings.base_url + path,
                    json=body,
                    params=params,
                    headers={"x-api-key": self.settings.api_key},
                )
        except httpx.HTTPError:
            raise HTTPException(
                503, "支付连接暂时不可用，请稍后查看订单状态。"
            ) from None
        if not response.is_success:
            # A timeout/5xx is ambiguous; never automatically create a second checkout.
            headers = (
                {"X-Creem-Rejected": "1"}
                if response.status_code in {400, 401, 403, 404, 422}
                else None
            )
            raise HTTPException(
                502, "支付服务暂时无法处理，请稍后重试。", headers=headers
            )
        try:
            data = response.json()
            if not isinstance(data, dict):
                raise TypeError()
            return data
        except (ValueError, TypeError):
            raise HTTPException(502, "支付服务返回异常") from None

    def validate_product(self, product, kind, *, admin_test=False):
        valid_cycle = product.get("billing_type") == (
            "onetime" if kind == "pack" else "recurring"
        )
        if kind == "plus":
            valid_cycle = valid_cycle and product.get("billing_period") == "every-month"
            valid_cycle = (
                valid_cycle and product.get("recurring_interval", "month") == "month"
            )
            valid_cycle = (
                valid_cycle and product.get("recurring_interval_count", 1) == 1
            )
        if not (
            product.get("id")
            == (
                self.settings.admin_test_product_id
                if admin_test
                else self.settings.product(kind)
            )
            and product.get("mode") == self.settings.mode
            and product.get("status") == "active"
            and product.get("currency") == "USD"
            and type(product.get("price")) is int
            and product.get("price")
            == (0 if admin_test else 499 if kind == "pack" else 999)
            and not product.get("trial_period_days")
            and not product.get("usage_prices")
            and not product.get("pay_what_you_want")
            and valid_cycle
        ):
            raise HTTPException(503, "购买方案尚未准备好，请稍后再来。")

    def config(self):
        return {
            "provider": "creem",
            "environment": self.settings.environment,
            "client_token": None,
            "country_code": None,
            "price_ids": {k: self.settings.product(k) for k in ("pack", "plus")},
            "preview_enabled": self.settings.configured,
            "checkout_enabled": self.settings.configured,
        }

    def prices(self):
        if not self.settings.configured:
            raise HTTPException(503, "购买暂未开放，请稍后再来。")
        with self._prices_lock:
            expires, cached = self._prices_cache
            if cached is not None and expires > time.monotonic():
                return cached
            result = {}
            def fetch_product(kind):
                product = self.call("GET", "/products/" + self.settings.product(kind))
                self.validate_product(product, kind)
                return product

            # Independent read-only lookups share one refresh, including concurrent visitors.
            with ThreadPoolExecutor(max_workers=2) as pool:
                products = list(pool.map(fetch_product, ("pack", "plus")))
            for product in products:
                result[product["id"]] = f"${product['price'] / 100:.2f}"
            # Checkout still independently validates the live product before charging.
            self._prices_cache = (time.monotonic() + 300, {"prices": result})
            return self._prices_cache[1]

    def checkout_view(self, order):
        return {
            "provider": "creem",
            "purchase_id": order.id,
            "price_id": order.price_id,
            "transaction_id": order.transaction_id,
            "checkout_url": order.checkout_url,
            "completed": order.status == "COMPLETED",
        }

    def checkout_user(self, db, request, admin_test):
        user = self.identity.current_user(db, request, required=True)
        if admin_test and not self.identity.is_admin(user):
            raise HTTPException(403, "仅管理员可以使用此功能")
        return user

    def checkout_configured(self, admin_test):
        return (
            self.settings.admin_test_configured
            if admin_test
            else self.settings.configured
        )

    @staticmethod
    def purchase_id(user_id, token, admin_test):
        prefix = "creem:admin-test:" if admin_test else "creem:purchase:"
        return service.token_hash(prefix + user_id + ":" + token)

    @staticmethod
    def pending_plus(user_id):
        # checkout.completed can precede subscription.paid. Keep that checkout
        # discoverable until subscription payment has been confirmed, too.
        return (
            select(BillingPurchase)
            .outerjoin(
                BillingSubscription,
                BillingPurchase.subscription_id == BillingSubscription.id,
            )
            .where(
                BillingPurchase.user_id == user_id,
                BillingPurchase.kind == "plus",
                or_(
                    BillingPurchase.status.in_(["CREATING", "READY"]),
                    (BillingPurchase.status == "COMPLETED")
                    & or_(
                        BillingSubscription.status == "pending",
                        (BillingSubscription.status == "active")
                        & (BillingSubscription.period_end == 0),
                    ),
                ),
            )
            .order_by(BillingPurchase.created_at, BillingPurchase.id)
        )

    def create_checkout(self, body, request, *, admin_test=False):
        resumed = self.resume_checkout(body, request, admin_test=admin_test)
        if resumed is not None:
            return resumed
        with service.transaction(self.factory) as db:
            user = self.checkout_user(db, request, admin_test)
            if not self.checkout_configured(admin_test):
                raise HTTPException(503, "购买暂未开放，请稍后再来。")
            product = (
                self.settings.admin_test_product_id
                if admin_test
                else self.settings.product(body.kind)
            )
            if body.price_id != product:
                raise HTTPException(409, "方案已更新，请刷新价格后重试。")
            self.identity.rate_limit(db, "checkout:" + user.id, limit=20, seconds=3600)
            # All requests for this account serialize before testing pending subscriptions.
            lock_token(db, "creem-user:" + user.id)
            oid = self.purchase_id(user.id, body.request_token, admin_test)
            lock_token(db, "creem-order:" + oid)
            order = db.get(BillingPurchase, oid)
            if order:
                if (
                    order.kind != body.kind
                    or order.price_id != product
                    or order.is_admin_test != admin_test
                ):
                    raise HTTPException(409, "订单商品不可更换")
                if order.status == "COMPLETED" or (
                    order.status == "READY" and order.checkout_url
                ):
                    return self.checkout_view(order)
                if order.status != "FAILED":
                    raise HTTPException(409, "订单仍在确认，请稍后查询；请勿重复付款。")
            if body.kind == "plus":
                if billing.active_subscription(db, user):
                    raise HTTPException(409, "Plus 已生效，无需重复订阅。")
                pending = db.scalar(
                    self.pending_plus(user.id).where(BillingPurchase.id != oid)
                )
                if pending:
                    # Another request reserved an order since resume_checkout.
                    # A retry will discover it; never create a second subscription.
                    raise HTTPException(409, "Plus 订单正在确认，请稍后重试。")
            if order:
                order.status = "CREATING"
            else:
                db.add(
                    BillingPurchase(
                        id=oid,
                        user_id=user.id,
                        kind=body.kind,
                        provider="creem",
                        price_id=product,
                        is_admin_test=admin_test,
                    )
                )
            uid, email = user.id, user.email
        # No database transaction remains open while calling the provider.
        try:
            self.validate_product(
                self.call("GET", "/products/" + product),
                body.kind,
                admin_test=admin_test,
            )
        except HTTPException:
            with service.transaction(self.factory) as db:
                db.get(BillingPurchase, oid).status = "FAILED"
            raise
        try:
            result = self.call(
                "POST",
                "/checkouts",
                {
                    "product_id": product,
                    "units": 1,
                    "request_id": oid,
                    "success_url": self.settings.site_url.rstrip("/")
                    + (
                        "/admin/payment-test?purchase="
                        if admin_test
                        else "/me?purchase="
                    )
                    + oid,
                    "metadata": {"purchase_id": oid, "user_id": uid},
                    **({"customer": {"email": email}} if email else {}),
                },
            )
            cid = external_id(result["id"])
            target = checkout_url(result["checkout_url"])
            if (
                result.get("mode") != self.settings.mode
                or object_id(result.get("product")) != product
            ):
                raise ValueError()
        except HTTPException as exc:
            if (exc.headers or {}).get("X-Creem-Rejected"):
                with service.transaction(self.factory) as db:
                    db.get(BillingPurchase, oid).status = "FAILED"
            raise
        except (ValueError, KeyError, TypeError):
            # Checkout might exist; leave CREATING for webhook recovery/manual reconciliation.
            raise HTTPException(502, "支付订单返回异常，请联系支持确认订单。") from None
        with service.transaction(self.factory) as db:
            lock_token(db, "creem-order:" + oid)
            order = db.get(BillingPurchase, oid)
            if order.transaction_id and order.transaction_id != cid:
                raise HTTPException(409, "支付订单不匹配")
            order.transaction_id, order.checkout_url = cid, target
            if order.status != "COMPLETED":
                order.status = "READY"
            return self.checkout_view(order)

    def resume_checkout(self, body, request, *, admin_test=False):
        """Reuse pending checkouts; only a confirmed expiry permits replacement."""
        with service.transaction(self.factory) as db:
            user = self.checkout_user(db, request, admin_test)
            if not self.checkout_configured(admin_test):
                return None
            oid = self.purchase_id(user.id, body.request_token, admin_test)
            order = db.get(BillingPurchase, oid)
            if body.kind == "plus" and not admin_test:
                if body.price_id != self.settings.plus_product_id:
                    raise HTTPException(409, "方案已更新，请刷新价格后重试。")
                lock_token(db, "creem-user:" + user.id)
                # Preserve completed-request idempotency; otherwise an active
                # subscription must not be sent back to an unpaid checkout.
                if (
                    not order or order.status != "COMPLETED"
                ) and billing.active_subscription(db, user):
                    raise HTTPException(409, "Plus 已生效，无需重复订阅。")
                if not order or order.status == "FAILED":
                    order = db.scalar(self.pending_plus(user.id))
                    if order:
                        oid = order.id
                        if order.provider != "creem":
                            raise HTTPException(
                                409, "已有其他支付平台的 Plus 订单，请联系支持确认。"
                            )
            if not order:
                return None
            if (
                order.kind != body.kind
                or order.price_id != body.price_id
                or order.is_admin_test != admin_test
                or order.provider != "creem"
            ):
                raise HTTPException(409, "订单商品不可更换")
            if order.status == "COMPLETED":
                return self.checkout_view(order)
            if order.status != "READY" or not order.checkout_url:
                return None
            self.identity.rate_limit(db, "checkout:" + user.id, limit=20, seconds=3600)
            cid = order.transaction_id
        if admin_test:
            self.validate_product(
                self.call("GET", "/products/" + order.price_id), "pack", admin_test=True
            )
        current = self.call("GET", "/checkouts", params={"checkout_id": cid})
        if (
            current.get("id") != cid
            or current.get("mode") != self.settings.mode
            or object_id(current.get("product")) != order.price_id
        ):
            raise HTTPException(502, "支付订单返回异常")
        with service.transaction(self.factory) as db:
            lock_token(db, "creem-order:" + oid)
            order = db.get(BillingPurchase, oid)
            if order.status == "COMPLETED":
                return self.checkout_view(order)
            if order.transaction_id != cid:
                raise HTTPException(409, "订单状态已更新，请重试。")
            if current.get("status") == "expired" and order.transaction_id == cid:
                order.status = "FAILED"
                order.transaction_id = order.checkout_url = None
                return None
            if current.get("status") not in {"pending", "processing", "completed"}:
                raise HTTPException(502, "支付订单状态异常")
            return {
                **self.checkout_view(order),
                "awaiting_confirmation": current["status"] == "completed",
            }

    def verify_signature(self, raw, signature):
        if not self.settings.webhook_secret or self.settings.environment not in {
            "test",
            "production",
        }:
            raise HTTPException(503, "Webhook 尚未配置")
        expected = hmac.new(
            self.settings.webhook_secret.encode(), raw, hashlib.sha256
        ).hexdigest()
        if not re.fullmatch(r"[a-fA-F0-9]{64}", signature) or not hmac.compare_digest(
            expected, signature.lower()
        ):
            raise HTTPException(401, "Webhook 签名无效")

    def fulfill(self, db, event):
        kind, data = event["eventType"], event["object"]
        eid = service.token_hash("creem:event:" + external_id(event["id"]))
        lock_token(db, "creem-event:" + eid)
        if db.get(BillingEvent, eid):
            return
        supported = {
            "checkout.completed",
            "subscription.paid",
            "subscription.active",
            "subscription.update",
            "subscription.scheduled_cancel",
            "subscription.canceled",
            "subscription.expired",
            "subscription.paused",
            "subscription.past_due",
            "subscription.unpaid",
            "subscription.trialing",
        }
        if kind not in supported:
            return
        if data.get("mode") != self.settings.mode:
            raise HTTPException(400, "支付环境不匹配")
        occurred = datetime.fromtimestamp(event["created_at"] / 1000, UTC)
        meta = data.get("metadata") or {}
        oid = meta.get("purchase_id") or (
            data.get("request_id") if kind == "checkout.completed" else None
        )
        sid = (
            object_id(data.get("subscription"))
            if kind == "checkout.completed"
            else data.get("id")
        )
        if sid:
            external_id(sid)
            lock_token(db, "creem-sub:" + sid)
        if oid:
            lock_token(db, "creem-order:" + oid)
        sub = db.get(BillingSubscription, sid) if sid else None
        order = db.get(BillingPurchase, oid) if oid else None
        if not order and sub and sub.provider == "creem":
            order = db.scalar(
                select(BillingPurchase).where(BillingPurchase.subscription_id == sid)
            )
        if not order:
            # Unrelated store products / dashboard test fixtures do not grant anything.
            if oid or (
                kind.startswith("subscription.")
                and object_id(data.get("product")) == self.settings.plus_product_id
            ):
                raise HTTPException(409, "支付订单尚未同步")
            return
        if (
            order.provider != "creem"
            or (sub and (sub.provider != "creem" or sub.user_id != order.user_id))
            or meta.get("user_id", order.user_id) != order.user_id
            or (oid and oid != order.id)
        ):
            raise HTTPException(400, "支付归属不匹配")
        if object_id(data.get("product")) != order.price_id:
            raise HTTPException(400, "支付商品不匹配")
        customer = external_id(object_id(data.get("customer")))
        if sub and sub.customer_id and customer != sub.customer_id:
            raise HTTPException(400, "支付客户不匹配")
        if kind == "checkout.completed":
            cid = external_id(data["id"])
            receipt = data["order"]
            if order.is_admin_test and (
                type(receipt.get("amount")) is not int
                or receipt["amount"] != 0
                or receipt.get("currency") != "USD"
                or (
                    "amount_paid" in receipt
                    and (
                        type(receipt["amount_paid"]) is not int
                        or receipt["amount_paid"] != 0
                    )
                )
            ):
                raise HTTPException(400, "测试订单必须为 USD 0")
            if (
                data.get("status") != "completed"
                or receipt.get("status") != "paid"
                or object_id(receipt.get("product")) != order.price_id
                or object_id(receipt.get("customer")) != customer
                or data.get("units", 1) != 1
                or (data.get("request_id") and data["request_id"] != order.id)
                or (order.transaction_id and order.transaction_id != cid)
            ):
                raise HTTPException(400, "支付订单不匹配")
            if order.kind == "pack" and sid:
                raise HTTPException(400, "支付商品不匹配")
            if order.kind == "plus" and not sid:
                raise HTTPException(400, "缺少订阅")
            order.transaction_id = cid
            if order.kind == "pack" and order.status != "COMPLETED":
                billing.wallet(db, user=db.get(User, order.user_id)).paid_balance += 10
            order.status = "COMPLETED"
            # The paid subscription event is the source of the paid-through date.
            # Checkout can arrive before or after it; linking never resets subscription state.
            if sid and not sub:
                sub = BillingSubscription(
                    id=sid,
                    user_id=order.user_id,
                    provider="creem",
                    customer_id=customer,
                    status="pending",
                    period_end=0,
                    last_event_at=datetime.fromtimestamp(0, UTC),
                )
                db.add(sub)
        else:
            if order.kind != "plus" or (
                order.subscription_id and order.subscription_id != sid
            ):
                raise HTTPException(400, "订阅订单不匹配")
            if not sub:
                sub = BillingSubscription(
                    id=sid,
                    user_id=order.user_id,
                    provider="creem",
                    customer_id=customer,
                    status="pending",
                    period_end=0,
                    last_event_at=datetime.fromtimestamp(0, UTC),
                )
                db.add(sub)
            previous = sub.last_event_at.replace(tzinfo=UTC)
            if kind == "subscription.paid":
                ends = int(timestamp(data["current_period_end_date"]).timestamp())
                # A paid notification may arrive after a newer state update. Record
                # payment without undoing a cancellation, pause or failed renewal.
                sub.period_end = max(sub.period_end, ends)
            if occurred > previous:
                status = data.get("status")
                if status not in {
                    "active",
                    "scheduled_cancel",
                    "canceled",
                    "expired",
                    "paused",
                    "past_due",
                    "unpaid",
                    "trialing",
                }:
                    raise ValueError("Invalid subscription status")
                sub.status = "active" if status == "scheduled_cancel" else status
                sub.cancel_at_period_end = status == "scheduled_cancel"
                sub.last_event_at = occurred
            # Only payment proves fulfillment, never subscription.active or a redirect.
            if kind == "subscription.paid":
                order.status = "COMPLETED"
        if sid:
            if order.subscription_id and order.subscription_id != sid:
                raise HTTPException(400, "订阅订单不匹配")
            db.flush()
            order.subscription_id = sid
        db.add(BillingEvent(id=eid, event_type=kind))
        db.flush()

    def process_webhook(self, raw, signature):
        self.verify_signature(raw, signature)
        try:
            event = json.loads(raw)
            if (
                not isinstance(event, dict)
                or not isinstance(event.get("object"), dict)
                or not isinstance(event.get("eventType"), str)
                or len(event["eventType"]) > 64
                or type(event.get("created_at")) not in {int, float}
            ):
                raise ValueError()
            with service.transaction(self.factory) as db:
                self.fulfill(db, event)
                from .financial_ledger import capture_creem

                capture_creem(db, event, self.settings)
            self.enrich_financial_record(event)
        except (
            ValueError,
            KeyError,
            TypeError,
            AttributeError,
            OverflowError,
            OSError,
        ):
            raise HTTPException(400, "Webhook 数据无效") from None

    def enrich_financial_record(self, event):
        """Fetch missing paid totals after commit; an API outage never blocks access."""
        data, kind = event["object"], event["eventType"]
        if kind not in {"checkout.completed", "subscription.paid"}:
            return
        ref = (
            object_id((data.get("order") or {}).get("transaction"))
            if kind == "checkout.completed"
            else data.get("last_transaction_id")
        )
        if not ref:
            return
        environment = (
            "production" if self.settings.environment == "production" else "test"
        )
        with self.factory() as db:
            item = db.scalar(
                select(BillingLedger).where(
                    BillingLedger.provider == "creem",
                    BillingLedger.environment == environment,
                    BillingLedger.kind == "payment",
                    or_(
                        BillingLedger.reference == ref,
                        BillingLedger.payment_reference == ref,
                    ),
                )
            )
            if not item or item.amount_minor is not None or not item.purchase_id:
                return
            entry_id = item.id
        try:
            transaction = self.call(
                "GET", "/transactions", params={"transaction_id": ref}
            )
        except HTTPException:
            # The signed event is persisted with an unknown amount. A later
            # webhook retry can enrich it without granting or counting twice.
            return
        if (
            transaction.get("id") != ref
            or transaction.get("mode") != self.settings.mode
            or transaction.get("status")
            not in {"paid", "refunded", "partially_refunded", "chargeback"}
            or object_id(transaction.get("customer")) != object_id(data.get("customer"))
        ):
            return
        if kind == "subscription.paid" and object_id(
            transaction.get("subscription")
        ) != data.get("id"):
            return
        if kind == "checkout.completed" and object_id(transaction.get("order")) != (
            data.get("order") or {}
        ).get("id"):
            return
        from .financial_ledger import money

        amount, currency = money(
            transaction.get("amount_paid"), transaction.get("currency")
        )
        if amount is not None:
            with service.transaction(self.factory) as db:
                lock_token(db, "ledger:" + entry_id)
                item = db.get(BillingLedger, entry_id)
                if item and item.amount_minor is None:
                    item.amount_minor, item.currency = amount, currency

    def router(self):
        router = APIRouter()

        @router.get("/api/billing/config")
        def config():
            return self.config()

        @router.get("/api/billing/prices")
        def prices():
            return self.prices()

        @router.get("/api/billing")
        def balance(request: Request, response: Response):
            with service.transaction(self.factory) as db:
                user, guest = self.identity.ensure(db, request, response)
                return {
                    **billing.balance(db, user, guest),
                    "checkout_enabled": self.settings.configured,
                }

        @router.get("/api/billing/purchases/{purchase_id}")
        def purchase_status(purchase_id: str, request: Request):
            with service.transaction(self.factory) as db:
                user = self.identity.current_user(db, request, required=True)
                order = db.get(BillingPurchase, purchase_id)
                if not order or order.user_id != user.id:
                    raise HTTPException(404, "订单不存在")
                if order.is_admin_test and not self.identity.is_admin(user):
                    raise HTTPException(403, "仅管理员可以使用此功能")
                sub = (
                    db.get(BillingSubscription, order.subscription_id)
                    if order.subscription_id
                    else None
                )
                fulfilled = (
                    order.status == "COMPLETED"
                    if order.kind == "pack"
                    else bool(
                        sub
                        and sub.status in {"active", "past_due"}
                        and sub.period_end > int(time.time())
                    )
                )
                return {
                    "kind": order.kind,
                    "is_admin_test": order.is_admin_test,
                    "price_id": order.price_id,
                    "fulfilled": fulfilled,
                    "status": order.status,
                }

        @router.post("/api/billing/checkout")
        def checkout(body: CheckoutInput, request: Request):
            return self.create_checkout(body, request)

        @router.get("/api/admin/payment-test")
        def admin_test_config(request: Request):
            with service.transaction(self.factory) as db:
                self.checkout_user(db, request, True)
            return {
                "enabled": self.settings.admin_test_configured,
                "environment": self.settings.environment,
                "product_id": self.settings.admin_test_product_id
                if self.settings.admin_test_configured
                else None,
            }

        @router.post("/api/admin/payment-test/checkout")
        def admin_test_checkout(body: AdminTestInput, request: Request):
            with service.transaction(self.factory) as db:
                self.checkout_user(db, request, True)
            if not self.settings.admin_test_configured:
                raise HTTPException(503, "测试入口尚未配置")
            checkout = CheckoutInput(
                kind="pack",
                price_id=self.settings.admin_test_product_id,
                request_token=body.request_token,
            )
            return self.create_checkout(checkout, request, admin_test=True)

        @router.post("/api/billing/subscription/cancel")
        def cancel(request: Request):
            with service.transaction(self.factory) as db:
                user = self.identity.current_user(db, request, required=True)
                self.identity.rate_limit(
                    db, "cancel:" + user.id, limit=10, seconds=3600
                )
                sub = billing.active_subscription(db, user)
                if not sub:
                    raise HTTPException(404, "没有有效订阅")
                if sub.provider != "creem":
                    raise HTTPException(409, "请通过原支付平台的收据链接管理该订阅。")
                sid = sub.id
                if sub.cancel_at_period_end:
                    return {"cancel_at_period_end": True}
            result = self.call(
                "POST",
                "/subscriptions/" + sid + "/cancel",
                {"mode": "scheduled", "onExecute": "cancel"},
            )
            if result.get("id") != sid or result.get("status") != "scheduled_cancel":
                raise HTTPException(502, "取消结果尚未确认，请稍后查询。")
            with service.transaction(self.factory) as db:
                lock_token(db, "creem-sub:" + sid)
                sub = db.get(BillingSubscription, sid)
                updated = (
                    timestamp(result["updated_at"])
                    if result.get("updated_at")
                    else None
                )
                if updated and updated > sub.last_event_at.replace(tzinfo=UTC):
                    sub.cancel_at_period_end = True
                    sub.last_event_at = updated
                # Signed notifications remain authoritative if they arrived meanwhile.
            return {"cancel_at_period_end": True}

        @router.post("/api/billing/creem/webhook")
        async def webhook(request: Request):
            chunks, size = [], 0
            async for chunk in request.stream():
                size += len(chunk)
                if size > 262144:
                    raise HTTPException(413, "Webhook 太大")
                chunks.append(chunk)
            await run_in_threadpool(
                self.process_webhook,
                b"".join(chunks),
                request.headers.get("creem-signature", ""),
            )
            return {"ok": True}

        return router
