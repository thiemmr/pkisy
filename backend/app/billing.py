"""Room-based entitlements. Game modes and joining never perform billing."""

import time

from fastapi import HTTPException
from sqlalchemy import func, select, update

from .games import lock_token
from .models import (
    BillingGiftMembership,
    BillingSubscription,
    BillingWallet,
    Room,
    RoomCharge,
)

FREE_GAMES = 3
GUEST_FREE_GAMES = 1


def free_limit(user):
    # The account's lifetime total includes its claimed guest trial. Signing in
    # unlocks the other two credits; repeated sign-ins never raise this limit.
    return FREE_GAMES if user else GUEST_FREE_GAMES


def wallet(db, user=None, guest=None):
    key = "u:" + user.id if user else "g:" + guest.id
    lock_token(db, "billing:" + key)
    item = db.scalar(
        select(BillingWallet).where(BillingWallet.id == key).with_for_update()
    )
    if item is None:
        item = BillingWallet(
            id=key,
            user_id=user.id if user else None,
            guest_id=None if user else guest.id,
            free_used=0,
            paid_balance=0,
        )
        db.add(item)
        db.flush()
    return item


def claim_guest_usage(db, guest, user):
    target = wallet(db, user=user)
    source = db.scalar(
        select(BillingWallet)
        .where(BillingWallet.id == "g:" + guest.id)
        .with_for_update()
    )
    if source:
        # A new guest after logout retains a spent-trial baseline, but only
        # actual rooms created by that guest are added to the account.
        target.free_used += db.scalar(
            select(func.count())
            .select_from(RoomCharge)
            .where(RoomCharge.wallet_id == source.id, RoomCharge.source == "free")
        )
        target.paid_balance += source.paid_balance
        source.free_used = source.paid_balance = 0
        db.execute(
            update(RoomCharge)
            .where(RoomCharge.wallet_id == source.id)
            .values(wallet_id=target.id)
        )
        db.flush()


def carry_trial_usage(db, fresh, user=None, previous=None):
    """Logging out rotates identity for privacy without resetting the trial."""
    from .models import User

    if not user and previous and previous.claimed_user_id:
        user = db.get(User, previous.claimed_user_id)
    if not user and not previous:
        return
    old = wallet(db, user=user, guest=previous)
    wallet(db, guest=fresh).free_used = min(GUEST_FREE_GAMES, old.free_used)


def active_subscription(db, user):
    if not user:
        return None
    return db.scalar(
        select(BillingSubscription)
        .where(
            BillingSubscription.user_id == user.id,
            BillingSubscription.status.in_(["active", "past_due"]),
            BillingSubscription.period_end > int(time.time()),
        )
        .order_by(BillingSubscription.period_end.desc())
        .limit(1)
    )


def gift_membership_until(db, user):
    membership = db.get(BillingGiftMembership, user.id) if user else None
    return (
        membership.expires_at
        if membership and membership.expires_at > int(time.time())
        else None
    )


def has_plus(db, user):
    return bool(active_subscription(db, user) or gift_membership_until(db, user))


def balance(db, user, guest):
    item = wallet(db, user, guest)
    subscription = active_subscription(db, user)
    gift_until = gift_membership_until(db, user)
    plus_until = (
        max(subscription.period_end if subscription else 0, gift_until or 0) or None
    )
    total = free_limit(user)
    free = max(0, total - item.free_used)
    return {
        "free_total": total,
        "free_used": item.free_used,
        "free_remaining": free,
        "pack_remaining": item.paid_balance,
        "remaining": free + item.paid_balance,
        "plus_active": bool(plus_until),
        "plus_until": plus_until,
        "gift_plus_until": gift_until,
        "subscription_plus_until": subscription.period_end if subscription else None,
        "cancel_at_period_end": subscription.cancel_at_period_end
        if subscription
        else False,
        "can_create": bool(plus_until or free + item.paid_balance > 0),
    }


def require_creation_credit(db, user, guest):
    if not balance(db, user, guest)["can_create"]:
        raise HTTPException(
            402,
            "创建额度已用完，请购买游戏包或开通 Plus。" if user
            else "游客试玩已用完，使用 Google 创建账号可再获得 2 局免费游戏。",
            headers={"X-Error-Code": "creation_credit_required"},
        )


def charge_room(db, room, user, guest, legacy=False):
    lock_token(db, "room-charge:" + room.id)
    prior = db.get(RoomCharge, room.id)
    if prior:
        return prior
    item = wallet(db, user, guest)
    if legacy:
        source = "free"
        item.free_used += 1
    elif has_plus(db, user):
        source = "plus"
    elif item.free_used < free_limit(user):
        source = "free"
        item.free_used += 1
    elif item.paid_balance > 0:
        source = "pack"
        item.paid_balance -= 1
    else:
        require_creation_credit(db, user, guest)
        raise RuntimeError("unreachable")
    entry = RoomCharge(room_id=room.id, wallet_id=item.id, source=source)
    db.add(entry)
    db.flush()
    return entry


def backfill_usage(db):
    # Existing creation records count as used trial games; never block access
    # to their rooms/results or change their Participant credentials.
    from .models import GuestIdentity, User

    rows = db.scalars(
        select(Room)
        .outerjoin(RoomCharge, RoomCharge.room_id == Room.id)
        .where(RoomCharge.room_id.is_(None))
    )
    for room in rows:
        user = db.get(User, room.creator_user_id) if room.creator_user_id else None
        guest = (
            db.get(GuestIdentity, room.creator_guest_id)
            if room.creator_guest_id
            else None
        )
        if user or guest:
            charge_room(db, room, user, guest, legacy=True)
