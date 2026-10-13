"""Small, session-authorized entitlement administration. No game-mode coupling."""

import time
from datetime import timezone
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, HTTPException, Query, Request
from pydantic import Field, field_validator, model_validator
from sqlalchemy import func, select

from . import billing, service
from .ai.schemas import StrictModel
from .games import lock_token
from .models import BillingGiftMembership, BillingGrant, User


class GrantInput(StrictModel):
    request_id: UUID = Field(strict=False)
    user_id: UUID = Field(strict=False)
    kind: Literal["games", "plus"]
    amount: int = Field(strict=True, ge=1, le=10000)
    reason: str = Field(min_length=1, max_length=300)

    @field_validator("reason")
    @classmethod
    def reason_valid(cls, value):
        value = value.strip()
        if not value or any(ord(c) < 32 for c in value):
            raise ValueError("请填写发放原因")
        return value

    @model_validator(mode="after")
    def duration_valid(self):
        if self.kind == "plus" and self.amount > 3650:
            raise ValueError("单次 Plus 赠送不能超过 3650 天")
        return self


def receipt(entry):
    return {
        "id": entry.id,
        "admin_user_id": entry.admin_user_id,
        "user_id": entry.user_id,
        "kind": entry.kind,
        "amount": entry.amount,
        "reason": entry.reason,
        "created_at": entry.created_at.replace(tzinfo=timezone.utc)
        if entry.created_at.tzinfo is None
        else entry.created_at,
        "before_balance": entry.before_balance,
        "after_balance": entry.after_balance,
    }


class AdminService:
    def __init__(self, factory, identity):
        self.factory, self.identity = factory, identity

    def require_admin(self, db, request):
        user = self.identity.current_user(db, request, required=True)
        if not self.identity.is_admin(user):
            raise HTTPException(403, "仅管理员可以使用此功能")
        return user

    def router(self):
        router = APIRouter(prefix="/api/admin", tags=["Admin"])

        @router.get("/users")
        def lookup(request: Request, query: str = Query(min_length=3, max_length=254)):
            with service.transaction(self.factory) as db:
                self.require_admin(db, request)
                value = query.strip()
                users = db.scalars(
                    select(User)
                    .where(
                        (User.id == value) | (func.lower(User.email) == value.lower())
                    )
                    .order_by(User.created_at, User.id)
                    .limit(10)
                )
                return {
                    "users": [
                        {
                            "id": user.id,
                            "email": user.email,
                            "nickname": user.nickname,
                            "status": user.status,
                            "billing": billing.balance(db, user, None),
                        }
                        for user in users
                    ]
                }

        @router.get("/grants")
        def history(request: Request, user_id: UUID | None = None):
            with service.transaction(self.factory) as db:
                self.require_admin(db, request)
                statement = select(BillingGrant)
                if user_id:
                    statement = statement.where(BillingGrant.user_id == str(user_id))
                entries = db.scalars(
                    statement.order_by(
                        BillingGrant.created_at.desc(), BillingGrant.id
                    ).limit(30)
                )
                return {"grants": [receipt(entry) for entry in entries]}

        @router.post("/grants")
        def grant(body: GrantInput, request: Request):
            with service.transaction(self.factory) as db:
                admin = self.require_admin(db, request)
                request_id, user_id = str(body.request_id), str(body.user_id)
                lock_token(db, "admin-grant:" + request_id)
                existing = db.get(BillingGrant, request_id)
                if existing:
                    if (
                        existing.admin_user_id,
                        existing.user_id,
                        existing.kind,
                        existing.amount,
                        existing.reason,
                    ) != (admin.id, user_id, body.kind, body.amount, body.reason):
                        raise HTTPException(409, "此发放标识已用于另一笔操作")
                    return {"grant": receipt(existing), "replayed": True}
                user = db.get(User, user_id)
                if not user:
                    raise HTTPException(404, "账号不存在，请先让用户注册或登录")
                if user.status != "ACTIVE":
                    raise HTTPException(409, "该账号不可用，不能发放")
                self.identity.rate_limit(
                    db, "admin-grant:" + admin.id, limit=60, seconds=600
                )
                before = billing.balance(db, user, None)
                if body.kind == "games":
                    billing.wallet(db, user=user).paid_balance += body.amount
                else:
                    membership = db.get(BillingGiftMembership, user.id)
                    if not membership:
                        membership = BillingGiftMembership(
                            user_id=user.id, expires_at=0
                        )
                        db.add(membership)
                    membership.expires_at = (
                        max(
                            int(time.time()),
                            membership.expires_at,
                            before["plus_until"] or 0,
                        )
                        + body.amount * 86400
                    )
                db.flush()
                after = billing.balance(db, user, None)
                entry = BillingGrant(
                    id=request_id,
                    admin_user_id=admin.id,
                    user_id=user.id,
                    kind=body.kind,
                    amount=body.amount,
                    reason=body.reason,
                    before_balance=before,
                    after_balance=after,
                )
                db.add(entry)
                db.flush()
                return {"grant": receipt(entry), "replayed": False}

        return router
