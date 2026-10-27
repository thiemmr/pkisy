"""Admin-only aggregates, with indexed date ranges and durable daily traffic totals."""

from datetime import UTC, datetime, timedelta
from typing import Literal

from fastapi import APIRouter, HTTPException, Query, Request
from sqlalchemy import func, or_, select

from . import service
from .admin import AdminService
from .financial_ledger import REPORT_TZ
from .games import lock_token
from .models import (
    AnalyticsDaily,
    AnalyticsState,
    BillingGiftMembership,
    BillingLedger,
    BillingPurchase,
    BillingSubscription,
    Game,
    User,
    as_utc,
)

MODES = ("most_likely", "knows_me", "role_test")


def bounds(day):
    start = datetime.combine(day, datetime.min.time(), REPORT_TZ).astimezone(UTC)
    return start, start + timedelta(days=1)


def traffic(db, day, end=None):
    start, stop = bounds(day)
    stop = min(stop, end) if end else stop
    users = db.scalar(
        select(func.count())
        .select_from(User)
        .where(User.created_at >= start, User.created_at < stop)
    )
    modes = dict(
        db.execute(
            select(Game.game_mode, func.count())
            .where(Game.created_at >= start, Game.created_at < stop)
            .group_by(Game.game_mode)
        ).all()
    )
    return {
        "date": day.isoformat(),
        "users": users,
        "games": sum(modes.values()),
        "modes": {mode: modes.get(mode, 0) for mode in MODES},
    }


def financial(db, start, end, environment):
    conditions = (
        BillingLedger.environment == environment,
        BillingLedger.occurred_at >= start,
        BillingLedger.occurred_at < end,
        BillingLedger.purchase_id.in_(
            select(BillingPurchase.id).where(BillingPurchase.is_admin_test.is_(False))
        ),
    )
    result = {}
    for kind in ("payment", "refund"):
        rows = db.execute(
            select(BillingLedger.currency, func.sum(BillingLedger.amount_minor))
            .where(
                *conditions,
                BillingLedger.kind == kind,
                BillingLedger.amount_minor.is_not(None),
            )
            .group_by(BillingLedger.currency)
        ).all()
        missing = db.scalar(
            select(func.count())
            .select_from(BillingLedger)
            .where(
                *conditions,
                BillingLedger.kind == kind,
                BillingLedger.amount_minor.is_(None),
            )
        )
        result[kind] = {
            "amounts": [
                {"currency": currency, "minor": int(amount)}
                for currency, amount in rows
            ],
            "missing": missing,
        }
    for kind, key in (("pack", "pack_sales"), ("plus", "new_plus")):
        result[key] = db.scalar(
            select(func.count())
            .select_from(BillingPurchase)
            .where(
                BillingPurchase.kind == kind,
                BillingPurchase.is_admin_test.is_(False),
                BillingPurchase.status == "COMPLETED",
                BillingPurchase.completed_at >= start,
                BillingPurchase.completed_at < end,
                BillingPurchase.completed_environment == environment,
            )
        )
    result["unmatched_refunds"] = db.scalar(
        select(func.count())
        .select_from(BillingLedger)
        .where(
            BillingLedger.kind == "refund",
            BillingLedger.environment == environment,
            BillingLedger.occurred_at >= start,
            BillingLedger.occurred_at < end,
            BillingLedger.purchase_id.is_(None),
        )
    )
    return result


def snapshot(db, days, environment, current=None):
    current = current or datetime.now(UTC)
    today = current.astimezone(REPORT_TZ).date()
    since = today - timedelta(days=days - 1)
    lock_token(db, "analytics-daily")
    cached = {
        row.day: row
        for row in db.scalars(
            select(AnalyticsDaily).where(
                AnalyticsDaily.day >= since.isoformat(),
                AnalyticsDaily.day < today.isoformat(),
            )
        )
    }
    series = []
    for offset in range(days):
        day = since + timedelta(days=offset)
        entry = cached.get(day.isoformat())
        data = entry.data if entry else traffic(db, day, current)
        series.append(data)
        if not entry and day < today:
            db.add(AnalyticsDaily(day=day.isoformat(), data=data))
    paid = select(BillingSubscription.user_id).where(
        BillingSubscription.status.in_(["active", "past_due"]),
        BillingSubscription.period_end > int(current.timestamp()),
    )
    gifts = select(BillingGiftMembership.user_id).where(
        BillingGiftMembership.expires_at > int(current.timestamp())
    )
    active_plus = db.scalar(
        select(func.count())
        .select_from(User)
        .where(User.status == "ACTIVE", or_(User.id.in_(paid), User.id.in_(gifts)))
    )
    recorded = select(BillingLedger.purchase_id).where(
        BillingLedger.kind == "payment", BillingLedger.purchase_id.is_not(None)
    )
    legacy = db.scalar(
        select(func.count())
        .select_from(BillingPurchase)
        .where(BillingPurchase.status == "COMPLETED", ~BillingPurchase.id.in_(recorded))
    )
    state = db.get(AnalyticsState, "financial_capture")
    return {
        "timezone": "Asia/Shanghai",
        "as_of": current,
        "days": days,
        "environment": environment,
        "today": series[-1],
        "total_users": db.scalar(
            select(func.count()).select_from(User).where(User.created_at < current)
        ),
        "active_plus": active_plus,
        "series": series,
        "modes": {mode: sum(row["modes"][mode] for row in series) for mode in MODES},
        "today_financial": financial(db, bounds(today)[0], current, environment),
        "financial": financial(db, bounds(since)[0], current, environment),
        "coverage": {"since": as_utc(state.started_at), "legacy_orders": legacy},
    }


class AnalyticsService(AdminService):
    def router(self):
        router = APIRouter(prefix="/api/admin", tags=["Admin"])

        @router.get("/analytics")
        def dashboard(
            request: Request,
            days: int = Query(default=30, ge=7, le=30),
            environment: Literal["production", "test"] = "production",
        ):
            with service.transaction(self.factory) as db:
                self.require_admin(db, request)
                if days not in {7, 30}:
                    raise HTTPException(422, "请选择 7 或 30 天")
                return snapshot(db, days, environment)

        return router
