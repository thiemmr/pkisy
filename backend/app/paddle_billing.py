"""Paddle Billing: server-priced checkout and verified, durable fulfillment."""

import hashlib
import hmac
import json
import os
import re
import time
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Literal

import httpx
from fastapi import APIRouter, HTTPException, Request, Response
from pydantic import BaseModel, Field
from sqlalchemy import and_, or_, select

from . import billing, service
from .games import lock_token
from .models import BillingEvent, BillingPurchase, BillingSubscription, User


@dataclass(frozen=True)
class PaddleSettings:
    environment: str = ""
    api_key: str = ""
    client_token: str = ""
    webhook_secret: str = ""
    pack_price_id: str = ""
    plus_price_id: str = ""

    @classmethod
    def from_env(cls):
        environment = os.getenv("PADDLE_ENV", "").strip()
        if environment == "live":
            environment = "production"
        if environment not in {"sandbox", "production"}:
            raise ValueError(
                "PADDLE_ENV must explicitly be sandbox or production (live)."
            )
        settings = cls(
            environment,
            os.getenv("PADDLE_API_KEY", "").strip(),
            os.getenv("PADDLE_CLIENT_TOKEN", "").strip(),
            os.getenv("PADDLE_WEBHOOK_SECRET", "").strip(),
            os.getenv("PADDLE_GAME_PACK_PRICE_ID", "").strip(),
            os.getenv("PADDLE_PLUS_MONTHLY_PRICE_ID", "").strip(),
        )
        for name, value, prefix in (
            ("PADDLE_API_KEY", settings.api_key, settings.api_key_prefix),
            (
                "PADDLE_CLIENT_TOKEN",
                settings.client_token,
                settings.client_token_prefix,
            ),
        ):
            if value and not value.startswith(prefix):
                raise ValueError(f"{name} must be a {environment} credential.")
        for name, value in (
            ("PADDLE_GAME_PACK_PRICE_ID", settings.pack_price_id),
            ("PADDLE_PLUS_MONTHLY_PRICE_ID", settings.plus_price_id),
        ):
            if value and not re.fullmatch(r"pri_[a-z0-9]{26}", value):
                raise ValueError(f"{name} must contain an actual Paddle Price ID.")
        if settings.pack_price_id and settings.pack_price_id == settings.plus_price_id:
            raise ValueError("Game Pack and Plus require different Price IDs.")
        return settings

    @property
    def api_key_prefix(self):
        return "pdl_sdbx_" if self.environment == "sandbox" else "pdl_live_"

    @property
    def client_token_prefix(self):
        return "test_" if self.environment == "sandbox" else "live_"

    @property
    def preview_configured(self):
        return bool(
            self.environment in {"sandbox", "production"}
            and self.client_token.startswith(self.client_token_prefix)
            and self.pack_price_id
            and self.plus_price_id
        )

    @property
    def configured(self):
        return (
            self.preview_configured
            and self.api_key.startswith(self.api_key_prefix)
            and all(
                (
                    self.api_key,
                    self.client_token,
                    self.webhook_secret,
                    self.pack_price_id,
                    self.plus_price_id,
                )
            )
        )

    @property
    def base_url(self):
        if self.environment == "sandbox":
            return "https://sandbox-api.paddle.com"
        if self.environment == "production":
            return "https://api.paddle.com"
        raise ValueError("PADDLE_ENV must explicitly be sandbox or production.")


class CheckoutInput(BaseModel):
    kind: Literal["pack", "plus"]
    price_id: str | None = Field(default=None, max_length=64)
    request_token: str = Field(
        min_length=32, max_length=128, pattern=r"^[A-Za-z0-9_-]+$"
    )


def timestamp(value):
    parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
    if parsed.tzinfo is None:
        raise ValueError("Payment timestamp requires a timezone")
    return parsed.astimezone(timezone.utc)


class PaddleBilling:
    def __init__(self, factory, identity, settings=None, transport=None):
        self.factory, self.identity = factory, identity
        self.settings = settings or PaddleSettings.from_env()
        self.transport = transport

    def call(self, method, path, body=None):
        if not self.settings.configured:
            raise HTTPException(503, "购买暂未开放，请稍后再来。")
        try:
            with httpx.Client(transport=self.transport, timeout=20) as client:
                result = client.request(
                    method,
                    self.settings.base_url + path,
                    json=body,
                    headers={
                        "Authorization": "Bearer " + self.settings.api_key,
                        "Paddle-Version": "1",
                    },
                )
        except httpx.HTTPError:
            raise HTTPException(
                503, "支付连接暂时不可用，请稍后查看订单状态。"
            ) from None
        if not result.is_success:
            raise HTTPException(
                502,
                "支付服务暂时无法处理，请稍后重试。",
                headers={"X-Paddle-Rejected": "1"},
            )
        try:
            return result.json()["data"]
        except (KeyError, ValueError):
            raise HTTPException(502, "支付服务返回异常，请稍后重试。") from None

    def verify_signature(self, raw, header):
        if not self.settings.webhook_secret:
            raise HTTPException(503, "Webhook 尚未配置")
        parts = {}
        for part in header.split(";"):
            key, sep, value = part.strip().partition("=")
            if sep:
                parts.setdefault(key, []).append(value)
        try:
            ts = parts["ts"][0]
            if abs(int(time.time()) - int(ts)) > 300:
                raise ValueError()
            expected = hmac.new(
                self.settings.webhook_secret.encode(),
                ts.encode() + b":" + raw,
                hashlib.sha256,
            ).hexdigest()
            if not any(
                hmac.compare_digest(expected, sig) for sig in parts.get("h1", [])
            ):
                raise ValueError()
        except (KeyError, ValueError, TypeError):
            raise HTTPException(401, "Webhook 签名无效") from None

    @staticmethod
    def matching_item(data, price_id):
        items = data.get("items", [])
        return (
            len(items) == 1
            and items[0].get("quantity") == 1
            and items[0].get("price", {}).get("id") == price_id
        )

    def fulfill(self, db, event):
        eid, kind, data = event["event_id"], event["event_type"], event["data"]
        lock_token(db, "paddle-event:" + eid)
        if db.get(BillingEvent, eid):
            return
        meta = data.get("custom_data") or {}
        purchase_id = meta.get("purchase_id")
        if kind.startswith("subscription."):
            # Renewal events carry the original transaction's custom_data.
            lock_token(db, "paddle-sub:" + data["id"])
        if purchase_id:
            lock_token(db, "paddle-purchase:" + purchase_id)
        order = db.get(BillingPurchase, purchase_id) if purchase_id else None
        subscription = (
            db.get(BillingSubscription, data["id"])
            if kind.startswith("subscription.")
            else None
        )
        owner = (
            subscription.user_id if subscription else (order.user_id if order else None)
        )
        if subscription and order and subscription.user_id != order.user_id:
            raise HTTPException(400, "支付归属不匹配")
        if owner and meta.get("user_id") not in {None, owner}:
            raise HTTPException(400, "支付归属不匹配")
        if (
            kind
            in {"transaction.created", "transaction.updated", "transaction.completed"}
            and order
        ):
            if not self.matching_item(data, order.price_id):
                raise HTTPException(400, "支付商品不匹配")
            renewal = (
                order.kind == "plus"
                and order.transaction_id
                and order.transaction_id != data["id"]
            )
            if renewal:
                renewed = (
                    db.get(BillingSubscription, data.get("subscription_id"))
                    if data.get("subscription_id")
                    else None
                )
                if renewed and renewed.user_id == owner:
                    db.add(BillingEvent(id=eid, event_type=kind))
                    return
                # A subscription notification can arrive after a renewal. Its
                # own signed event controls access; do not credit this order.
                db.add(BillingEvent(id=eid, event_type=kind))
                return
            if order.transaction_id and order.transaction_id != data["id"]:
                raise HTTPException(400, "支付订单不匹配")
            if not order.transaction_id:
                order.transaction_id = data["id"]
                order.status = "READY"
            if (
                kind == "transaction.completed"
                and data.get("status") == "completed"
                and order.status != "COMPLETED"
            ):
                order.transaction_id, order.status = data["id"], "COMPLETED"
                if order.kind == "pack":
                    billing.wallet(db, user=db.get(User, owner)).paid_balance += 10
        elif kind.startswith("subscription.") and owner:
            if order and order.kind != "plus":
                raise HTTPException(400, "订阅商品不匹配")
            if not self.matching_item(data, self.settings.plus_price_id):
                raise HTTPException(400, "订阅商品不匹配")
            occurred = timestamp(event["occurred_at"])
            previous = subscription.last_event_at if subscription else None
            if previous and previous.replace(tzinfo=timezone.utc) >= occurred:
                db.add(BillingEvent(id=eid, event_type=kind))
                return
            if not subscription:
                subscription = BillingSubscription(
                    id=data["id"], user_id=owner, period_end=0
                )
                db.add(subscription)
            if (
                order
                and order.subscription_id
                and order.subscription_id != subscription.id
            ):
                raise HTTPException(400, "订阅订单不匹配")
            period = data.get("current_billing_period") or {}
            ends = (
                int(timestamp(period["ends_at"]).timestamp())
                if period.get("ends_at")
                else subscription.period_end
            )
            # Failed renewals never extend access into a new unpaid period.
            if data["status"] == "past_due":
                ends = min(ends, subscription.period_end)
            subscription.status = data["status"]
            subscription.period_end = ends
            subscription.cancel_at_period_end = (
                data.get("scheduled_change") or {}
            ).get("action") == "cancel"
            subscription.last_event_at = occurred
            if order:
                # Subscription can precede transaction.completed. Flush it
                # before assigning the purchase's nullable foreign key.
                db.flush()
                order.subscription_id = subscription.id
        db.add(BillingEvent(id=eid, event_type=kind))
        db.flush()

    def router(self):
        router = APIRouter()

        @router.get("/api/billing/config")
        def public_config(request: Request, response: Response):
            response.headers["Cache-Control"] = "no-store"
            country = request.headers.get("x-vercel-ip-country", "").strip().upper()
            from .paddle_countries import COUNTRIES

            return {
                "environment": self.settings.environment,
                "client_token": self.settings.client_token
                if self.settings.preview_configured
                else None,
                "price_ids": {
                    "pack": self.settings.pack_price_id,
                    "plus": self.settings.plus_price_id,
                },
                "country_code": country if country in COUNTRIES else None,
                "preview_enabled": self.settings.preview_configured,
                "checkout_enabled": self.settings.configured,
            }

        @router.get("/api/billing/purchases/{purchase_id}")
        def purchase_status(purchase_id: str, request: Request, response: Response):
            response.headers["Cache-Control"] = "no-store"
            with service.transaction(self.factory) as db:
                user = self.identity.current_user(db, request, required=True)
                order = db.get(BillingPurchase, purchase_id)
                if not order or order.user_id != user.id:
                    raise HTTPException(404, "订单不存在")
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
                        and sub.status == "active"
                        and sub.period_end > int(time.time())
                    )
                )
                return {
                    "kind": order.kind,
                    "fulfilled": fulfilled,
                    "status": order.status,
                }

        @router.get("/api/billing")
        def get_balance(request: Request, response: Response):
            with service.transaction(self.factory) as db:
                user, guest = self.identity.ensure(db, request, response)
                return {
                    **billing.balance(db, user, guest),
                    "checkout_enabled": bool(self.settings.configured),
                }

        @router.post("/api/billing/checkout")
        def checkout(body: CheckoutInput, request: Request, response: Response):
            with service.transaction(self.factory) as db:
                user = self.identity.current_user(db, request, required=True)
                self.identity.ensure(db, request, response)
                if not self.settings.configured:
                    raise HTTPException(503, "购买暂未开放，请稍后再来。")
                expected_price = (
                    self.settings.pack_price_id
                    if body.kind == "pack"
                    else self.settings.plus_price_id
                )
                if body.price_id is not None and body.price_id != expected_price:
                    raise HTTPException(409, "方案已更新，请刷新价格后重试。")
                self.identity.rate_limit(
                    db, "checkout:" + user.id, limit=20, seconds=3600
                )
                if body.kind == "plus" and billing.active_subscription(db, user):
                    raise HTTPException(409, "Plus 已生效，无需重复订阅。")
                oid = service.token_hash(
                    "purchase:" + user.id + ":" + body.request_token
                )
                lock_token(db, "paddle-purchase:" + oid)
                prior = db.get(BillingPurchase, oid)
                if prior:
                    if prior.kind != body.kind:
                        raise HTTPException(409, "订单商品不可更换")
                    if not prior.transaction_id and prior.status != "FAILED":
                        raise HTTPException(
                            409, "订单仍在确认，请稍后重试；请勿重复付款。"
                        )
                    if prior.status == "COMPLETED":
                        return {"completed": True, "purchase_id": prior.id}
                    if prior.transaction_id:
                        if prior.price_id != expected_price:
                            raise HTTPException(
                                409, "方案已更新，请联系支持确认原订单。"
                            )
                        return self.checkout_view(prior, user.email)
                price = (
                    self.settings.pack_price_id
                    if body.kind == "pack"
                    else self.settings.plus_price_id
                )
                if body.kind == "plus":
                    lock_token(db, "plus-checkout:" + user.id)
                    pending = db.scalar(
                        select(BillingPurchase)
                        .where(
                            BillingPurchase.user_id == user.id,
                            BillingPurchase.kind == "plus",
                            or_(
                                BillingPurchase.status.in_(["CREATING", "READY"]),
                                and_(
                                    BillingPurchase.status == "COMPLETED",
                                    BillingPurchase.subscription_id.is_(None),
                                ),
                            ),
                            BillingPurchase.id != oid,
                        )
                        .limit(1)
                    )
                    if pending:
                        raise HTTPException(
                            409, "已有 Plus 订单，请完成或关闭原订单后再试。"
                        )
                if prior:
                    prior.status = "CREATING"
                    prior.price_id = price
                else:
                    db.add(
                        BillingPurchase(
                            id=oid, user_id=user.id, kind=body.kind, price_id=price
                        )
                    )
                uid, email = user.id, user.email
            # No database write lock is held during the network request. In an
            # ambiguous timeout, retain CREATING rather than create a duplicate.
            try:
                configured_price = self.call("GET", "/prices/" + price)
                amount = configured_price.get("unit_price", {})
                cycle = configured_price.get("billing_cycle")
                valid_cycle = (
                    cycle is None
                    if body.kind == "pack"
                    else bool(
                        cycle
                        and cycle.get("interval") == "month"
                        and cycle.get("frequency") == 1
                    )
                )
                if (
                    amount.get("currency_code") != "USD"
                    or amount.get("amount") != ("499" if body.kind == "pack" else "999")
                    or not valid_cycle
                    or configured_price.get("status") != "active"
                    or configured_price.get("trial_period") is not None
                ):
                    raise HTTPException(503, "购买方案尚未准备好，请稍后再来。")
            except HTTPException:
                with service.transaction(self.factory) as db:
                    db.get(BillingPurchase, oid).status = "FAILED"
                raise
            try:
                result = self.call(
                    "POST",
                    "/transactions",
                    {
                        "items": [{"price_id": price, "quantity": 1}],
                        "collection_mode": "automatic",
                        "custom_data": {"purchase_id": oid, "user_id": uid},
                    },
                )
            except HTTPException as exc:
                if (exc.headers or {}).get("X-Paddle-Rejected"):
                    with service.transaction(self.factory) as db:
                        db.get(BillingPurchase, oid).status = "FAILED"
                raise
            with service.transaction(self.factory) as db:
                lock_token(db, "paddle-purchase:" + oid)
                order = db.get(BillingPurchase, oid)
                if order.transaction_id and order.transaction_id != result["id"]:
                    raise HTTPException(409, "订单不匹配")
                order.transaction_id = result["id"]
                if order.status != "COMPLETED":
                    order.status = "READY"
            return self.checkout_view(order, email)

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
                if sub.provider != "paddle":
                    raise HTTPException(409, "请通过原支付平台的收据链接管理该订阅。")
                sid = sub.id
                if sub.cancel_at_period_end:
                    return {"cancel_at_period_end": True}
            result = self.call(
                "POST",
                "/subscriptions/" + sid + "/cancel",
                {"effective_from": "next_billing_period"},
            )
            with service.transaction(self.factory) as db:
                sub = db.get(BillingSubscription, sid)
                sub.cancel_at_period_end = True
                if result.get("updated_at"):
                    updated = timestamp(result["updated_at"])
                    previous = sub.last_event_at
                    if not previous or updated > previous.replace(tzinfo=timezone.utc):
                        sub.last_event_at = updated
            return {"cancel_at_period_end": True}

        @router.post("/api/billing/paddle/webhook")
        async def webhook(request: Request):
            chunks, size = [], 0
            async for chunk in request.stream():
                size += len(chunk)
                if size > 262144:
                    raise HTTPException(413, "Webhook 太大")
                chunks.append(chunk)
            raw = b"".join(chunks)
            self.verify_signature(raw, request.headers.get("Paddle-Signature", ""))
            try:
                event = json.loads(raw)
                if not all(
                    isinstance(event.get(k), str) and 0 < len(event[k]) <= 128
                    for k in ("event_id", "event_type", "occurred_at")
                ):
                    raise ValueError()
                if not isinstance(event.get("data"), dict):
                    raise TypeError()
                with service.transaction(self.factory) as db:
                    self.fulfill(db, event)
                    from .financial_ledger import capture_paddle

                    capture_paddle(db, event, self.settings)
            except (ValueError, KeyError, TypeError, AttributeError):
                raise HTTPException(400, "Webhook 数据无效") from None
            return {"ok": True}

        return router

    def checkout_view(self, order, email):
        return {
            "transaction_id": order.transaction_id,
            "purchase_id": order.id,
            "price_id": order.price_id,
            "email": email,
            "completed": False,
        }
